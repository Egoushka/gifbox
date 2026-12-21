//! GIF and still-image edits: caption, speed, reverse, boomerang, resize, loop count, trim,
//! rotate, flip and colour adjustments.

use crate::error::{Error, Result};
use ab_glyph::{point, Font, FontRef, PxScale, ScaleFont};
use serde::{Deserialize, Serialize};

static FONT: &[u8] = include_bytes!("../assets/Anton-Regular.ttf");

#[derive(Clone)]
pub struct Frame {
    pub rgba: Vec<u8>,
    /// Hundredths of a second.
    pub delay: u16,
}

#[derive(Clone)]
pub struct Anim {
    pub w: u32,
    pub h: u32,
    pub frames: Vec<Frame>,
    /// `None` = forever.
    pub repeat: Option<u16>,
}

#[derive(Clone, Debug, Serialize, Deserialize, PartialEq)]
#[serde(tag = "op", rename_all = "snake_case")]
pub enum Op {
    Caption {
        top: Option<String>,
        bottom: Option<String>,
    },
    Speed {
        factor: f32,
    },
    Reverse,
    Boomerang,
    Width {
        px: u32,
    },
    Loop {
        times: Option<u16>,
    },
    Rotate {
        degrees: i32,
    },
    Flip {
        #[serde(default)]
        horizontal: bool,
        #[serde(default)]
        vertical: bool,
    },
    Adjust {
        #[serde(default = "one")]
        brightness: f32,
        #[serde(default = "one")]
        contrast: f32,
        #[serde(default = "one")]
        saturation: f32,
    },
    Trim {
        #[serde(default)]
        start: f32,
        #[serde(default = "one")]
        end: f32,
    },
}

fn one() -> f32 {
    1.0
}

pub fn decode(bytes: &[u8]) -> Result<Anim> {
    if bytes.starts_with(b"GIF8") {
        decode_gif(bytes)
    } else if bytes.starts_with(&[0x89, b'P', b'N', b'G']) || bytes.starts_with(&[0xFF, 0xD8]) {
        let img = image::load_from_memory(bytes)
            .map_err(|e| Error::Image(e.to_string()))?
            .to_rgba8();
        Ok(Anim {
            w: img.width(),
            h: img.height(),
            frames: vec![Frame {
                rgba: img.into_raw(),
                delay: 10,
            }],
            repeat: None,
        })
    } else {
        Err(Error::Image(
            "only GIF, PNG and JPEG can be edited; convert video with ffmpeg first".into(),
        ))
    }
}

fn decode_gif(bytes: &[u8]) -> Result<Anim> {
    let mut opts = gif::DecodeOptions::new();
    opts.set_color_output(gif::ColorOutput::RGBA);
    let mut dec = opts
        .read_info(std::io::Cursor::new(bytes))
        .map_err(|e| Error::Image(e.to_string()))?;
    let (w, h) = (dec.width() as usize, dec.height() as usize);
    let mut canvas = vec![0u8; w * h * 4];
    let mut frames = Vec::new();
    while let Some(f) = dec
        .read_next_frame()
        .map_err(|e| Error::Image(e.to_string()))?
    {
        let saved = if f.dispose == gif::DisposalMethod::Previous {
            Some(canvas.clone())
        } else {
            None
        };
        let (fl, ft, fw, fh) = (
            f.left as usize,
            f.top as usize,
            f.width as usize,
            f.height as usize,
        );
        for y in 0..fh {
            if ft + y >= h {
                break;
            }
            for x in 0..fw {
                if fl + x >= w {
                    break;
                }
                let s = (y * fw + x) * 4;
                if f.buffer[s + 3] == 0 {
                    continue;
                }
                let d = ((ft + y) * w + fl + x) * 4;
                canvas[d..d + 4].copy_from_slice(&f.buffer[s..s + 4]);
            }
        }
        frames.push(Frame {
            rgba: canvas.clone(),
            delay: if f.delay == 0 { 10 } else { f.delay },
        });
        match f.dispose {
            gif::DisposalMethod::Background => {
                for y in 0..fh {
                    if ft + y >= h {
                        break;
                    }
                    for x in 0..fw {
                        if fl + x >= w {
                            break;
                        }
                        let d = ((ft + y) * w + fl + x) * 4;
                        canvas[d..d + 4].copy_from_slice(&[0, 0, 0, 0]);
                    }
                }
            }
            gif::DisposalMethod::Previous => {
                if let Some(s) = saved {
                    canvas = s;
                }
            }
            _ => {}
        }
    }
    if frames.is_empty() {
        return Err(Error::Image("GIF has no frames".into()));
    }
    Ok(Anim {
        w: w as u32,
        h: h as u32,
        frames,
        repeat: None,
    })
}

pub fn encode(a: &Anim) -> Result<Vec<u8>> {
    let mut out = Vec::new();
    {
        let mut enc = gif::Encoder::new(&mut out, a.w as u16, a.h as u16, &[])
            .map_err(|e| Error::Image(e.to_string()))?;
        enc.set_repeat(match a.repeat {
            None => gif::Repeat::Infinite,
            Some(n) => gif::Repeat::Finite(n),
        })
        .map_err(|e| Error::Image(e.to_string()))?;
        for f in &a.frames {
            let mut px = f.rgba.clone();
            let mut fr = gif::Frame::from_rgba_speed(a.w as u16, a.h as u16, &mut px, 10);
            fr.delay = f.delay;
            enc.write_frame(&fr)
                .map_err(|e| Error::Image(e.to_string()))?;
        }
    }
    Ok(out)
}

pub fn apply(mut a: Anim, ops: &[Op]) -> Result<Anim> {
    for op in ops {
        match op {
            Op::Width { px } => {
                if *px == 0 {
                    return Err(Error::Image("width must be above 0".into()));
                }
                let nh = ((a.h as f64) * (*px as f64) / (a.w as f64))
                    .round()
                    .max(1.0) as u32;
                for f in &mut a.frames {
                    let img = image::RgbaImage::from_raw(a.w, a.h, std::mem::take(&mut f.rgba))
                        .ok_or_else(|| Error::Image("bad frame".into()))?;
                    f.rgba = image::imageops::resize(
                        &img,
                        *px,
                        nh,
                        image::imageops::FilterType::Triangle,
                    )
                    .into_raw();
                }
                a.w = *px;
                a.h = nh;
            }
            Op::Caption { top, bottom } => {
                for (text, is_top) in [(top, true), (bottom, false)] {
                    if let Some(t) = text.as_deref().map(str::trim).filter(|t| !t.is_empty()) {
                        let ov = caption_overlay(a.w, a.h, t, is_top)?;
                        for f in &mut a.frames {
                            blend(&mut f.rgba, &ov);
                        }
                    }
                }
            }
            Op::Speed { factor } => {
                if factor.is_nan() || *factor <= 0.0 {
                    return Err(Error::Image("speed factor must be above 0".into()));
                }
                for f in &mut a.frames {
                    f.delay = ((f.delay as f32 / factor).round() as u16).max(2);
                }
            }
            Op::Reverse => a.frames.reverse(),
            Op::Boomerang => {
                let n = a.frames.len();
                if n > 2 {
                    let back: Vec<Frame> = a.frames[1..n - 1].iter().rev().cloned().collect();
                    a.frames.extend(back);
                } else if n == 2 {
                    a.frames.push(a.frames[0].clone());
                }
            }
            Op::Loop { times } => a.repeat = *times,
            Op::Rotate { degrees } => {
                if degrees % 90 != 0 {
                    return Err(Error::Image("rotate by 90 degree steps".into()));
                }
                let deg = degrees.rem_euclid(360) as u32;
                if deg == 0 {
                    continue;
                }
                let (ow, oh) = (a.w, a.h);
                let mut rotated = Vec::with_capacity(a.frames.len());
                for f in &a.frames {
                    rotated.push(rotate_rgba(&f.rgba, ow, oh, deg));
                }
                let (nw, nh) = if deg == 180 { (ow, oh) } else { (oh, ow) };
                for (f, (rgba, _, _)) in a.frames.iter_mut().zip(rotated) {
                    f.rgba = rgba;
                }
                a.w = nw;
                a.h = nh;
            }
            Op::Flip {
                horizontal,
                vertical,
            } => {
                for f in &mut a.frames {
                    if *horizontal {
                        flip_horizontal(&mut f.rgba, a.w, a.h);
                    }
                    if *vertical {
                        flip_vertical(&mut f.rgba, a.w, a.h);
                    }
                }
            }
            Op::Adjust {
                brightness,
                contrast,
                saturation,
            } => {
                let values = [*brightness, *contrast, *saturation];
                if values.iter().any(|v| !v.is_finite() || *v < 0.0) {
                    return Err(Error::Image(
                        "brightness, contrast and saturation must be 0 or above".into(),
                    ));
                }
                for f in &mut a.frames {
                    adjust_rgba(&mut f.rgba, *brightness, *contrast, *saturation);
                }
            }
            Op::Trim { start, end } => {
                let (s, e) = (start.clamp(0.0, 1.0), end.clamp(0.0, 1.0));
                if e <= s {
                    return Err(Error::Image("trim end must be after start".into()));
                }
                if a.frames.len() > 1 {
                    let n = a.frames.len() as f32;
                    let from = ((s * n).floor() as usize).min(a.frames.len() - 1);
                    let to = ((e * n).ceil() as usize).clamp(from + 1, a.frames.len());
                    a.frames = a.frames[from..to].to_vec();
                }
            }
        }
    }
    Ok(a)
}

fn rotate_rgba(src: &[u8], w: u32, h: u32, deg: u32) -> (Vec<u8>, u32, u32) {
    let (nw, nh) = if deg == 180 { (w, h) } else { (h, w) };
    let mut out = vec![0u8; src.len()];
    for y in 0..h {
        for x in 0..w {
            let (nx, ny) = match deg {
                90 => (h - 1 - y, x),
                180 => (w - 1 - x, h - 1 - y),
                _ => (y, w - 1 - x),
            };
            let s = ((y * w + x) * 4) as usize;
            let d = ((ny * nw + nx) * 4) as usize;
            out[d..d + 4].copy_from_slice(&src[s..s + 4]);
        }
    }
    (out, nw, nh)
}

fn flip_horizontal(rgba: &mut [u8], w: u32, h: u32) {
    let row = (w * 4) as usize;
    for y in 0..h as usize {
        let base = y * row;
        for x in 0..(w as usize / 2) {
            let a = base + x * 4;
            let b = base + (w as usize - 1 - x) * 4;
            for k in 0..4 {
                rgba.swap(a + k, b + k);
            }
        }
    }
}

fn flip_vertical(rgba: &mut [u8], w: u32, h: u32) {
    let row = (w * 4) as usize;
    for y in 0..(h as usize / 2) {
        let top = y * row;
        let bottom = (h as usize - 1 - y) * row;
        for k in 0..row {
            rgba.swap(top + k, bottom + k);
        }
    }
}

fn adjust_rgba(rgba: &mut [u8], brightness: f32, contrast: f32, saturation: f32) {
    for px in rgba.chunks_exact_mut(4) {
        if px[3] == 0 {
            continue;
        }
        let mut c = [
            px[0] as f32 / 255.0,
            px[1] as f32 / 255.0,
            px[2] as f32 / 255.0,
        ];
        for v in &mut c {
            *v = ((*v - 0.5) * contrast + 0.5) * brightness;
        }
        let luma = 0.299 * c[0] + 0.587 * c[1] + 0.114 * c[2];
        for v in &mut c {
            *v = (luma + (*v - luma) * saturation).clamp(0.0, 1.0);
        }
        for i in 0..3 {
            px[i] = (c[i] * 255.0).round().clamp(0.0, 255.0) as u8;
        }
    }
}

pub fn process(bytes: &[u8], ops: &[Op]) -> Result<Vec<u8>> {
    let was_gif = bytes.starts_with(b"GIF8");
    let out = apply(decode(bytes)?, ops)?;
    if !was_gif && out.frames.len() == 1 {
        let img = image::RgbaImage::from_raw(out.w, out.h, out.frames[0].rgba.clone())
            .ok_or_else(|| Error::Image("bad frame".into()))?;
        let mut png = std::io::Cursor::new(Vec::new());
        image::DynamicImage::ImageRgba8(img)
            .write_to(&mut png, image::ImageFormat::Png)
            .map_err(|e| Error::Image(e.to_string()))?;
        return Ok(png.into_inner());
    }
    encode(&out)
}

fn blend(dst: &mut [u8], overlay: &[u8]) {
    for (d, o) in dst.chunks_exact_mut(4).zip(overlay.chunks_exact(4)) {
        let oa = o[3] as u32;
        if oa == 0 {
            continue;
        }
        let da = d[3] as u32;
        let out_a = oa + da * (255 - oa) / 255;
        for i in 0..3 {
            let num = o[i] as u32 * oa + d[i] as u32 * da * (255 - oa) / 255;
            d[i] = num.checked_div(out_a).unwrap_or(0) as u8;
        }
        d[3] = out_a as u8;
    }
}

fn text_width<F: Font>(font: &F, scale: PxScale, s: &str) -> f32 {
    let sf = font.as_scaled(scale);
    let mut w = 0.0;
    let mut prev = None;
    for c in s.chars() {
        let id = sf.glyph_id(c);
        if let Some(p) = prev {
            w += sf.kern(p, id);
        }
        w += sf.h_advance(id);
        prev = Some(id);
    }
    w
}

/// Split words into at most `n` lines of balanced width at the reference scale.
fn wrap(font: &FontRef, words: &[&str], n: usize) -> Vec<String> {
    let rs = PxScale::from(100.0);
    let total = text_width(font, rs, &words.join(" "));
    let widest = words
        .iter()
        .map(|w| text_width(font, rs, w))
        .fold(0.0, f32::max);
    let mut cap = (total / n as f32).max(widest);
    loop {
        let mut lines: Vec<String> = Vec::new();
        let mut cur = String::new();
        for w in words {
            let trial = if cur.is_empty() {
                (*w).to_string()
            } else {
                format!("{cur} {w}")
            };
            if !cur.is_empty() && text_width(font, rs, &trial) > cap {
                lines.push(std::mem::take(&mut cur));
                cur = (*w).to_string();
            } else {
                cur = trial;
            }
        }
        if !cur.is_empty() {
            lines.push(cur);
        }
        if lines.len() <= n {
            return lines;
        }
        cap *= 1.05;
    }
}

/// Full-size RGBA overlay with the caption in white with a black outline, sized to fit.
fn caption_overlay(w: u32, h: u32, text: &str, top: bool) -> Result<Vec<u8>> {
    let font = FontRef::try_from_slice(FONT).map_err(|e| Error::Image(e.to_string()))?;
    let text = text.to_uppercase();
    let words: Vec<&str> = text.split_whitespace().collect();
    if words.is_empty() {
        return Ok(vec![0; (w * h * 4) as usize]);
    }
    let (max_w, max_h) = (w as f32 * 0.94, h as f32 * 0.30);
    let rs = PxScale::from(100.0);
    let line_h100 = font.as_scaled(rs).height();
    // Largest size across 1..=4 lines that fits the box.
    let mut best: Option<(f32, Vec<String>)> = None;
    for n in 1..=4usize.min(words.len()) {
        let lines = wrap(&font, &words, n);
        let widest = lines
            .iter()
            .map(|l| text_width(&font, rs, l))
            .fold(0.0, f32::max);
        let size = (100.0 * max_w / widest).min(100.0 * max_h / (lines.len() as f32 * line_h100));
        if best.as_ref().is_none_or(|b| size > b.0) {
            best = Some((size, lines));
        }
    }
    let (size, lines) = best.unwrap();
    let scale = PxScale::from(size);
    let sf = font.as_scaled(scale);
    let line_h = sf.height();
    let block_h = line_h * lines.len() as f32;
    let margin = h as f32 * 0.03;
    let y0 = if top {
        margin
    } else {
        h as f32 - margin - block_h
    };

    let mut fill = vec![0f32; (w * h) as usize];
    for (li, line) in lines.iter().enumerate() {
        let lw = text_width(&font, scale, line);
        let mut x = (w as f32 - lw) / 2.0;
        let base = y0 + li as f32 * line_h + sf.ascent();
        let mut prev = None;
        for c in line.chars() {
            let id = sf.glyph_id(c);
            if let Some(p) = prev {
                x += sf.kern(p, id);
            }
            let mut g = id.with_scale(scale);
            g.position = point(x, base);
            if let Some(og) = font.outline_glyph(g) {
                let b = og.px_bounds();
                og.draw(|gx, gy, cov| {
                    let px = b.min.x as i32 + gx as i32;
                    let py = b.min.y as i32 + gy as i32;
                    if px >= 0 && py >= 0 && (px as u32) < w && (py as u32) < h {
                        let i = (py as u32 * w + px as u32) as usize;
                        fill[i] = fill[i].max(cov);
                    }
                });
            }
            x += sf.h_advance(id);
            prev = Some(id);
        }
    }
    // Outline: the fill dilated by a radius that scales with the text.
    let r = (size / 14.0).round().max(1.0) as i32;
    let mut offsets = Vec::new();
    for dy in -r..=r {
        for dx in -r..=r {
            if dx * dx + dy * dy <= r * r {
                offsets.push((dx, dy));
            }
        }
    }
    let (y_from, y_to) = {
        let a = (y0 as i32 - r - 1).max(0);
        let b = ((y0 + block_h) as i32 + r + 2).min(h as i32);
        (a, b)
    };
    let mut out = vec![0u8; (w * h * 4) as usize];
    for y in y_from..y_to {
        for x in 0..w as i32 {
            let mut stroke = 0f32;
            for (dx, dy) in &offsets {
                let (nx, ny) = (x + dx, y + dy);
                if nx >= 0 && ny >= 0 && (nx as u32) < w && (ny as u32) < h {
                    stroke = stroke.max(fill[(ny as u32 * w + nx as u32) as usize]);
                }
            }
            if stroke > 0.0 {
                let f = fill[(y as u32 * w + x as u32) as usize];
                let i = ((y as u32 * w + x as u32) * 4) as usize;
                let white = (255.0 * f / stroke).round() as u8;
                out[i] = white;
                out[i + 1] = white;
                out[i + 2] = white;
                out[i + 3] = (255.0 * stroke).round() as u8;
            }
        }
    }
    Ok(out)
}

#[cfg(test)]
pub mod tests {
    use super::*;

    /// A tiny animated GIF: `n` solid frames with delays 10, 20, 30...
    pub fn sample_gif(n: usize, w: u16, h: u16) -> Vec<u8> {
        let mut out = Vec::new();
        {
            let mut enc = gif::Encoder::new(&mut out, w, h, &[]).unwrap();
            enc.set_repeat(gif::Repeat::Infinite).unwrap();
            for i in 0..n {
                let mut px = vec![0u8; w as usize * h as usize * 4];
                for p in px.chunks_exact_mut(4) {
                    p.copy_from_slice(&[(i * 80) as u8, 120, 200, 255]);
                }
                let mut f = gif::Frame::from_rgba_speed(w, h, &mut px, 10);
                f.delay = (10 * (i + 1)) as u16;
                enc.write_frame(&f).unwrap();
            }
        }
        out
    }

    fn delays(b: &[u8]) -> Vec<u16> {
        decode(b).unwrap().frames.iter().map(|f| f.delay).collect()
    }

    #[test]
    fn round_trip_keeps_frames_and_delays() {
        let g = sample_gif(3, 64, 48);
        let out = process(&g, &[]).unwrap();
        assert_eq!(delays(&out), vec![10, 20, 30]);
    }

    #[test]
    fn speed_reverse_boomerang() {
        let g = sample_gif(3, 64, 48);
        assert_eq!(
            delays(&process(&g, &[Op::Speed { factor: 2.0 }]).unwrap()),
            vec![5, 10, 15]
        );
        assert_eq!(
            delays(&process(&g, &[Op::Reverse]).unwrap()),
            vec![30, 20, 10]
        );
        assert_eq!(
            delays(&process(&g, &[Op::Boomerang]).unwrap()),
            vec![10, 20, 30, 20]
        );
    }

    #[test]
    fn caption_changes_pixels_on_every_frame_and_keeps_size() {
        let g = sample_gif(2, 200, 120);
        let before = decode(&g).unwrap();
        let out = decode(
            &process(
                &g,
                &[Op::Caption {
                    top: Some("deal with it".into()),
                    bottom: Some("now".into()),
                }],
            )
            .unwrap(),
        )
        .unwrap();
        assert_eq!((out.w, out.h), (200, 120));
        assert_eq!(out.frames.len(), 2);
        for (a, b) in before.frames.iter().zip(&out.frames) {
            let changed = a
                .rgba
                .chunks(4)
                .zip(b.rgba.chunks(4))
                .filter(|(x, y)| x[..3] != y[..3])
                .count();
            assert!(
                changed > 200,
                "caption should touch pixels, touched {changed}"
            );
        }
    }

    #[test]
    fn width_resizes_keeping_aspect() {
        let g = sample_gif(2, 200, 100);
        let out = decode(&process(&g, &[Op::Width { px: 100 }]).unwrap()).unwrap();
        assert_eq!((out.w, out.h), (100, 50));
    }

    #[test]
    fn video_is_refused_with_a_hint() {
        let e = decode(b"\x00\x00\x00\x18ftypmp42").err().unwrap();
        assert!(e.to_string().contains("ffmpeg"));
    }

    #[test]
    fn rotate_flip_adjust_and_trim_change_frames() {
        let g = sample_gif(4, 64, 48);
        let rotated = decode(
            &process(
                &g,
                &[
                    Op::Rotate { degrees: 90 },
                    Op::Flip {
                        horizontal: true,
                        vertical: false,
                    },
                    Op::Adjust {
                        brightness: 1.2,
                        contrast: 1.1,
                        saturation: 0.0,
                    },
                    Op::Trim {
                        start: 0.25,
                        end: 0.75,
                    },
                ],
            )
            .unwrap(),
        )
        .unwrap();
        assert_eq!((rotated.w, rotated.h), (48, 64));
        assert_eq!(rotated.frames.len(), 2);
        assert_eq!(
            delays(
                &process(
                    &g,
                    &[Op::Trim {
                        start: 0.25,
                        end: 0.75
                    }]
                )
                .unwrap()
            ),
            vec![20, 30]
        );
        let gray = decode(
            &process(
                &g,
                &[Op::Adjust {
                    brightness: 1.0,
                    contrast: 1.0,
                    saturation: 0.0,
                }],
            )
            .unwrap(),
        )
        .unwrap();
        for (a, b) in decode(&g).unwrap().frames.iter().zip(&gray.frames) {
            let before = a
                .rgba
                .chunks_exact(4)
                .filter(|p| p[0] != p[1] || p[1] != p[2])
                .count();
            let after = b
                .rgba
                .chunks_exact(4)
                .filter(|p| p[0] != p[1] || p[1] != p[2])
                .count();
            assert!(before > 0);
            assert_eq!(after, 0);
        }
        assert!(process(
            &g,
            &[Op::Trim {
                start: 0.8,
                end: 0.2
            }]
        )
        .is_err());
    }

    #[test]
    fn still_images_stay_png_after_edit() {
        let img = image::RgbaImage::from_pixel(40, 20, image::Rgba([20, 120, 220, 255]));
        let mut png = std::io::Cursor::new(Vec::new());
        image::DynamicImage::ImageRgba8(img)
            .write_to(&mut png, image::ImageFormat::Png)
            .unwrap();
        let src = png.into_inner();
        let out = process(
            &src,
            &[
                Op::Rotate { degrees: 90 },
                Op::Caption {
                    top: Some("hi".into()),
                    bottom: None,
                },
            ],
        )
        .unwrap();
        assert!(out.starts_with(&[0x89, b'P', b'N', b'G']));
        let a = decode(&out).unwrap();
        assert_eq!((a.w, a.h), (20, 40));
    }
}
