use std::cmp::Reverse;
use std::collections::BinaryHeap;

use nucleo_matcher::pattern::{Atom, Pattern};
use nucleo_matcher::{Config, Matcher, Utf32Str, Utf32String};
use serde::{Deserialize, Serialize};
use tsify_next::Tsify;
use unicode_segmentation::UnicodeSegmentation;
use wasm_bindgen::prelude::*;

#[derive(Tsify, Serialize, Deserialize, Default, Clone, Copy)]
#[tsify(into_wasm_abi, from_wasm_abi)]
#[serde(rename_all = "lowercase")]
pub enum CaseMatching {
	#[default]
	Ignore,
	Smart,
	Respect,
}

#[derive(Tsify, Serialize, Deserialize, Default, Clone, Copy)]
#[tsify(into_wasm_abi, from_wasm_abi)]
#[serde(rename_all = "lowercase")]
pub enum Normalization {
	#[default]
	Smart,
	Never,
}

#[derive(Tsify, Serialize, Deserialize, Default, Clone, Copy)]
#[tsify(into_wasm_abi, from_wasm_abi)]
#[serde(rename_all = "lowercase")]
pub enum AtomKind {
	#[default]
	Fuzzy,
	Substring,
	Prefix,
	Postfix,
	Exact,
}

impl From<CaseMatching> for nucleo_matcher::pattern::CaseMatching {
	fn from(val: CaseMatching) -> Self {
		match val {
			CaseMatching::Ignore => Self::Ignore,
			CaseMatching::Smart => Self::Smart,
			CaseMatching::Respect => Self::Respect,
		}
	}
}

impl From<Normalization> for nucleo_matcher::pattern::Normalization {
	fn from(val: Normalization) -> Self {
		match val {
			Normalization::Smart => Self::Smart,
			Normalization::Never => Self::Never,
		}
	}
}

impl From<AtomKind> for nucleo_matcher::pattern::AtomKind {
	fn from(val: AtomKind) -> Self {
		match val {
			AtomKind::Fuzzy => Self::Fuzzy,
			AtomKind::Substring => Self::Substring,
			AtomKind::Prefix => Self::Prefix,
			AtomKind::Postfix => Self::Postfix,
			AtomKind::Exact => Self::Exact,
		}
	}
}

#[derive(Tsify, Serialize, Deserialize, Default)]
#[tsify(into_wasm_abi, from_wasm_abi)]
#[serde(rename_all = "camelCase")]
pub struct MatcherOptions {
	/// Treat `/` and `\` as word boundaries (default: false)
	#[serde(default)]
	pub match_paths: bool,
	/// Boost matches near the start of the haystack (default: false)
	#[serde(default)]
	pub prefer_prefix: bool,
	/// Case sensitivity mode (default: "ignore")
	#[serde(default)]
	pub case_matching: CaseMatching,
	/// Unicode normalization mode (default: "smart")
	#[serde(default)]
	pub normalization: Normalization,
}

#[derive(Tsify, Serialize, Deserialize, Default)]
#[tsify(into_wasm_abi, from_wasm_abi)]
#[serde(rename_all = "camelCase")]
pub struct MatchOptions {
	/// Case sensitivity mode – overrides the constructor default for this call
	#[tsify(optional)]
	pub case_matching: Option<CaseMatching>,
	/// Unicode normalization mode – overrides the constructor default for this call
	#[tsify(optional)]
	pub normalization: Option<Normalization>,
	/// Cap the result set to the top N matches by score (skips marshaling the rest)
	#[tsify(optional)]
	pub max_results: Option<u32>,
}

#[wasm_bindgen(typescript_custom_section)]
const TS_APPEND: &str = r#"
export type MatchResult = [item: string, score: number];
export type MatchResultWithIndices = [item: string, score: number, indices: number[]];
export type IndexedMatchResult = { indices: Uint32Array; scores: Uint32Array };
"#;

// Unvalidated JS input, typed for the `.d.ts` only. A `&mut self` method parses
// these itself: a conversion error thrown by wasm-bindgen before the call would
// never release the borrow and poison the instance.
#[wasm_bindgen]
extern "C" {
	#[wasm_bindgen(typescript_type = "MatchOptions")]
	pub type JsMatchOptions;
	#[wasm_bindgen(typescript_type = "AtomKind")]
	pub type JsAtomKind;
	#[wasm_bindgen(typescript_type = "string[]")]
	pub type JsStringArray;
}

fn parse_arg<T: serde::de::DeserializeOwned>(what: &str, value: JsValue) -> Result<T, JsError> {
	serde_wasm_bindgen::from_value(value).map_err(|e| {
		let msg = JsValue::from(e).unchecked_into::<js_sys::Error>().message();
		JsError::new(&format!("invalid {what}: {msg}"))
	})
}

fn scored_to_js(items: &[String], scored: &[(usize, u32)]) -> JsValue {
	let result = js_sys::Array::new();
	for &(idx, score) in scored {
		let pair = js_sys::Array::new();
		pair.push(&JsValue::from_str(&items[idx]));
		pair.push(&JsValue::from_f64(score as f64));
		result.push(&pair);
	}
	result.into()
}

fn scored_to_indexed_js(scored: &[(usize, u32)]) -> JsValue {
	let (indices_buf, scores_buf): (Vec<u32>, Vec<u32>) = scored
		.iter()
		.map(|&(idx, score)| (idx as u32, score))
		.unzip();
	let indices_arr = js_sys::Uint32Array::from(indices_buf.as_slice());
	let scores_arr = js_sys::Uint32Array::from(scores_buf.as_slice());
	let obj = js_sys::Object::new();
	js_sys::Reflect::set(&obj, &JsValue::from_str("indices"), &indices_arr).unwrap();
	js_sys::Reflect::set(&obj, &JsValue::from_str("scores"), &scores_arr).unwrap();
	obj.into()
}

struct Prepared<'a> {
	pattern: &'a Pattern,
	items: &'a [String],
	haystacks: &'a [Utf32String],
	matcher: &'a mut Matcher,
	max: Option<usize>,
}

struct PatternCache {
	text: String,
	case_matching: nucleo_matcher::pattern::CaseMatching,
	normalization: nucleo_matcher::pattern::Normalization,
	atom_kind: Option<nucleo_matcher::pattern::AtomKind>,
	pattern: Pattern,
}

#[wasm_bindgen]
pub struct NucleoMatcher {
	matcher: Matcher,
	items: Vec<String>,
	haystacks: Vec<Utf32String>,
	case_matching: nucleo_matcher::pattern::CaseMatching,
	normalization: nucleo_matcher::pattern::Normalization,
	cache: Option<PatternCache>,
}

#[wasm_bindgen]
impl NucleoMatcher {
	/// Create a new matcher with items and optional configuration.
	#[wasm_bindgen(constructor)]
	pub fn new(items: Vec<String>, options: Option<MatcherOptions>) -> NucleoMatcher {
		let opts = options.unwrap_or_default();

		let mut config = Config::DEFAULT;
		if opts.match_paths {
			config = config.match_paths();
		}
		if opts.prefer_prefix {
			config.prefer_prefix = true;
		}

		let haystacks = items
			.iter()
			.map(|s| Utf32String::from(s.as_str()))
			.collect();

		NucleoMatcher {
			matcher: Matcher::new(config),
			items,
			haystacks,
			case_matching: opts.case_matching.into(),
			normalization: opts.normalization.into(),
			cache: None,
		}
	}

	/// Replace the stored item list.
	#[wasm_bindgen(js_name = "setItems")]
	pub fn set_items(&mut self, items: JsStringArray) -> Result<(), JsError> {
		let items: Vec<String> = parse_arg("items", items.into())?;
		self.haystacks = items
			.iter()
			.map(|s| Utf32String::from(s.as_str()))
			.collect();
		self.items = items;
		Ok(())
	}

	/// Match a pattern (with fzf-like syntax: `^`, `$`, `'`, `!`) against stored items.
	/// Returns `[item, score]` pairs sorted by score.
	#[wasm_bindgen(js_name = "matchPattern", unchecked_return_type = "MatchResult[]")]
	pub fn match_pattern(
		&mut self,
		pattern: js_sys::JsString,
		options: Option<JsMatchOptions>,
	) -> Result<JsValue, JsError> {
		let p = self.prepare(pattern, None, options)?;
		Ok(scored_to_js(
			p.items,
			&score_all(p.pattern, p.haystacks, p.matcher, p.max),
		))
	}

	/// Match a literal pattern against stored items using the specified matching kind.
	/// The whole pattern is one needle: no fzf syntax, no splitting on spaces,
	/// no `\` escapes. Use `matchPattern` for word-based search.
	#[wasm_bindgen(js_name = "matchLiteral", unchecked_return_type = "MatchResult[]")]
	pub fn match_literal(
		&mut self,
		pattern: js_sys::JsString,
		kind: Option<JsAtomKind>,
		options: Option<JsMatchOptions>,
	) -> Result<JsValue, JsError> {
		let p = self.prepare(pattern, Some(kind), options)?;
		Ok(scored_to_js(
			p.items,
			&score_all(p.pattern, p.haystacks, p.matcher, p.max),
		))
	}

	/// Match a pattern (with fzf-like syntax) and return parallel typed arrays of
	/// haystack indices + scores. Skips copying matched strings across the WASM
	/// boundary — the caller looks up `items[indices[i]]` on the JS side.
	#[wasm_bindgen(js_name = "matchPatternIndexed", unchecked_return_type = "IndexedMatchResult")]
	pub fn match_pattern_indexed(
		&mut self,
		pattern: js_sys::JsString,
		options: Option<JsMatchOptions>,
	) -> Result<JsValue, JsError> {
		let p = self.prepare(pattern, None, options)?;
		Ok(scored_to_indexed_js(&score_all(
			p.pattern,
			p.haystacks,
			p.matcher,
			p.max,
		)))
	}

	/// Match a literal pattern and return parallel typed arrays of haystack
	/// indices + scores. See `matchPatternIndexed` for the marshaling rationale.
	#[wasm_bindgen(js_name = "matchLiteralIndexed", unchecked_return_type = "IndexedMatchResult")]
	pub fn match_literal_indexed(
		&mut self,
		pattern: js_sys::JsString,
		kind: Option<JsAtomKind>,
		options: Option<JsMatchOptions>,
	) -> Result<JsValue, JsError> {
		let p = self.prepare(pattern, Some(kind), options)?;
		Ok(scored_to_indexed_js(&score_all(
			p.pattern,
			p.haystacks,
			p.matcher,
			p.max,
		)))
	}

	/// Match a pattern (with fzf-like syntax) and return match indices for highlighting.
	/// Returns `[item, score, indices[]]` triples sorted by score.
	#[wasm_bindgen(js_name = "matchPatternIndices", unchecked_return_type = "MatchResultWithIndices[]")]
	pub fn match_pattern_indices(
		&mut self,
		pattern: js_sys::JsString,
		options: Option<JsMatchOptions>,
	) -> Result<JsValue, JsError> {
		let p = self.prepare(pattern, None, options)?;
		Ok(match_with_indices(
			p.pattern,
			p.items,
			p.haystacks,
			p.matcher,
			p.max,
		))
	}

	/// Match a literal pattern and return match indices for highlighting.
	#[wasm_bindgen(js_name = "matchLiteralIndices", unchecked_return_type = "MatchResultWithIndices[]")]
	pub fn match_literal_indices(
		&mut self,
		pattern: js_sys::JsString,
		kind: Option<JsAtomKind>,
		options: Option<JsMatchOptions>,
	) -> Result<JsValue, JsError> {
		let p = self.prepare(pattern, Some(kind), options)?;
		Ok(match_with_indices(
			p.pattern,
			p.items,
			p.haystacks,
			p.matcher,
			p.max,
		))
	}

	/// Score a single haystack string against a pattern (with fzf-like syntax).
	/// Returns the score as a number, or `undefined` if no match.
	#[wasm_bindgen]
	pub fn score(
		&mut self,
		pattern: js_sys::JsString,
		haystack: js_sys::JsString,
		options: Option<JsMatchOptions>,
	) -> Result<Option<u32>, JsError> {
		let haystack: String = parse_arg("haystack", haystack.into())?;
		let p = self.prepare(pattern, None, options)?;
		let mut buf = Vec::new();
		let haystack_utf32 = Utf32Str::new(&haystack, &mut buf);
		Ok(p.pattern.score(haystack_utf32, p.matcher))
	}
}

impl NucleoMatcher {
	/// Resolve per-call options against the constructor defaults and refresh the
	/// cached pattern. `literal` is `None` for fzf syntax, `Some(kind)` for a
	/// literal match. Returns the pattern and `maxResults` cap alongside the
	/// fields the match methods need, borrowed separately.
	fn prepare(
		&mut self,
		pattern: js_sys::JsString,
		literal: Option<Option<JsAtomKind>>,
		options: Option<JsMatchOptions>,
	) -> Result<Prepared<'_>, JsError> {
		let pattern: String = parse_arg("pattern", pattern.into())?;
		let options: Option<MatchOptions> = parse_arg("options", options.into())?;
		let opts = options.as_ref();
		let cm = opts
			.and_then(|o| o.case_matching)
			.map_or(self.case_matching, Into::into);
		let norm = opts
			.and_then(|o| o.normalization)
			.map_or(self.normalization, Into::into);
		let atom_kind = literal
			.map(|kind| parse_arg::<Option<AtomKind>>("kind", kind.into()))
			.transpose()?
			.map(|kind| kind.unwrap_or_default().into());
		self.ensure_pattern(&pattern, cm, norm, atom_kind);
		Ok(Prepared {
			pattern: &self.cache.as_ref().unwrap().pattern,
			items: &self.items,
			haystacks: &self.haystacks,
			matcher: &mut self.matcher,
			max: opts.and_then(|o| o.max_results).map(|n| n as usize),
		})
	}

	fn ensure_pattern(
		&mut self,
		text: &str,
		cm: nucleo_matcher::pattern::CaseMatching,
		norm: nucleo_matcher::pattern::Normalization,
		atom_kind: Option<nucleo_matcher::pattern::AtomKind>,
	) {
		if let Some(c) = &self.cache {
			if c.atom_kind == atom_kind
				&& c.case_matching == cm
				&& c.normalization == norm
				&& c.text == text
			{
				return;
			}
		}
		let pattern = match atom_kind {
			None => {
				if let Some(c) = self.cache.as_mut() {
					if c.atom_kind.is_none() {
						c.pattern.reparse(text, cm, norm);
						c.text.clear();
						c.text.push_str(text);
						c.case_matching = cm;
						c.normalization = norm;
						return;
					}
				}
				Pattern::parse(text, cm, norm)
			}
			// One atom from the whole text: `Pattern::new` would split on spaces
			// and unescape `\ `.
			Some(kind) => {
				let mut pattern = Pattern::default();
				if !text.is_empty() {
					pattern.atoms.push(Atom::new(text, cm, norm, kind, false));
				}
				pattern
			}
		};
		self.cache = Some(PatternCache {
			text: text.to_string(),
			case_matching: cm,
			normalization: norm,
			atom_kind,
			pattern,
		});
	}
}

fn score_all(
	pat: &Pattern,
	haystacks: &[Utf32String],
	matcher: &mut Matcher,
	max: Option<usize>,
) -> Vec<(usize, u32)> {
	if pat.atoms.is_empty() {
		let n = max.map_or(haystacks.len(), |k| k.min(haystacks.len()));
		return (0..n).map(|i| (i, 0)).collect();
	}
	match max {
		Some(0) => Vec::new(),
		Some(k) if k < haystacks.len() => {
			let mut heap: BinaryHeap<Reverse<(u32, usize)>> = BinaryHeap::with_capacity(k + 1);
			for (i, h) in haystacks.iter().enumerate() {
				if let Some(score) = pat.score(h.slice(..), matcher) {
					if heap.len() < k {
						heap.push(Reverse((score, i)));
					} else if heap.peek().is_some_and(|&Reverse((s, _))| score > s) {
						heap.pop();
						heap.push(Reverse((score, i)));
					}
				}
			}
			let mut scored: Vec<(usize, u32)> =
				heap.into_iter().map(|Reverse((s, i))| (i, s)).collect();
			scored.sort_unstable_by(|a, b| b.1.cmp(&a.1).then(a.0.cmp(&b.0)));
			scored
		}
		_ => {
			let mut scored: Vec<(usize, u32)> = haystacks
				.iter()
				.enumerate()
				.filter_map(|(i, h)| pat.score(h.slice(..), matcher).map(|s| (i, s)))
				.collect();
			scored.sort_unstable_by(|a, b| b.1.cmp(&a.1).then(a.0.cmp(&b.0)));
			scored
		}
	}
}

/// nucleo indexes an item by grapheme (`chars::graphemes`); JS indexes strings by
/// UTF-16 unit. ASCII items without `\r\n` are stored byte for byte, so they pass
/// through (mirrors nucleo's private `has_ascii_graphemes`).
/// Relies on nucleo's default `unicode-segmentation` feature: without it nucleo
/// indexes by `char` and these offsets are wrong.
fn to_utf16_indices(item: &str, mut idxs: Vec<u32>) -> Vec<u32> {
	if !item.is_ascii() || item.contains("\r\n") {
		let starts: Vec<u32> = item
			.graphemes(true)
			.scan(0, |pos, g| {
				let start = *pos;
				*pos += g.encode_utf16().count() as u32;
				Some(start)
			})
			.collect();
		for i in &mut idxs {
			*i = starts[*i as usize];
		}
	}
	idxs
}

fn match_with_indices(
	pat: &Pattern,
	items: &[String],
	haystacks: &[Utf32String],
	matcher: &mut Matcher,
	max: Option<usize>,
) -> JsValue {
	let scored: Vec<(usize, u32, Vec<u32>)> = match max {
		Some(0) => Vec::new(),
		Some(k) if k < haystacks.len() => {
			// First pass: score-only top-K via the heap path in `score_all`.
			// Second pass: gather indices for just the K winners.
			let top = score_all(pat, haystacks, matcher, Some(k));
			let mut indices: Vec<u32> = Vec::new();
			top.into_iter()
				.filter_map(|(i, _)| {
					indices.clear();
					pat.indices(haystacks[i].slice(..), matcher, &mut indices)
						.map(|score| {
							indices.sort_unstable();
							indices.dedup();
							(i, score, std::mem::take(&mut indices))
						})
				})
				.collect()
		}
		_ => {
			let mut acc: Vec<(usize, u32, Vec<u32>)> = Vec::new();
			let mut indices: Vec<u32> = Vec::new();
			for (i, haystack) in haystacks.iter().enumerate() {
				indices.clear();
				if let Some(score) = pat.indices(haystack.slice(..), matcher, &mut indices) {
					indices.sort_unstable();
					indices.dedup();
					acc.push((i, score, std::mem::take(&mut indices)));
				}
			}
			acc.sort_unstable_by(|a, b| b.1.cmp(&a.1).then(a.0.cmp(&b.0)));
			acc
		}
	};

	let result = js_sys::Array::new();
	for (idx, score, idxs) in scored {
		let triple = js_sys::Array::new();
		triple.push(&JsValue::from_str(&items[idx]));
		triple.push(&JsValue::from_f64(score as f64));
		let js_indices = js_sys::Array::new();
		for i in to_utf16_indices(&items[idx], idxs) {
			js_indices.push(&JsValue::from_f64(i as f64));
		}
		triple.push(&js_indices);
		result.push(&triple);
	}
	result.into()
}
