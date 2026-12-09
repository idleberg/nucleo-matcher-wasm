import { afterEach, beforeEach, describe, expect, test } from 'vitest'
import { NucleoMatcher } from '../dist/nucleo_wasm.mjs'

const FRUITS = ['apple', 'apricot', 'banana', 'blueberry', 'cherry', 'grape', 'grapefruit']
const PATHS = ['src/components/Button.tsx', 'src/utils/helpers.ts', 'tests/index.test.ts']

describe('NucleoMatcher', () => {
  describe('constructor', () => {
    test('creates a matcher with default options', () => {
      const matcher = new NucleoMatcher(FRUITS)
      expect(matcher).toBeInstanceOf(NucleoMatcher)
      matcher.free()
    })

    test('accepts an empty item list', () => {
      const matcher = new NucleoMatcher([])
      expect(matcher).toBeInstanceOf(NucleoMatcher)
      matcher.free()
    })

    test('accepts all MatcherOptions', () => {
      const matcher = new NucleoMatcher(FRUITS, {
        matchPaths: true,
        preferPrefix: true,
        caseMatching: 'respect',
        normalization: 'never',
      })
      expect(matcher).toBeInstanceOf(NucleoMatcher)
      matcher.free()
    })
  })

  describe('matchLiteral', () => {
    let matcher: NucleoMatcher

    beforeEach(() => {
      matcher = new NucleoMatcher(FRUITS)
    })

    afterEach(() => {
      matcher.free()
    })

    test('returns matches for fuzzy kind (default)', () => {
      const results = matcher.matchLiteral('ap') as [string, number][]
      expect(results.length).toBeGreaterThan(0)
      const items = results.map(([item]) => item)
      expect(items).toContain('apple')
      expect(items).toContain('apricot')
      expect(items).toContain('grape')
      expect(items).toContain('grapefruit')
    })

    test('fuzzy kind returns [item, score] tuples', () => {
      const results = matcher.matchLiteral('apple') as [string, number][]
      expect(results.length).toBeGreaterThan(0)
      const [item, score] = results[0]
      expect(typeof item).toBe('string')
      expect(typeof score).toBe('number')
    })

    test('substring kind only returns items containing the substring', () => {
      const results = matcher.matchLiteral('erry', 'substring') as [string, number][]
      const items = results.map(([item]) => item)
      expect(items).toContain('blueberry')
      expect(items).toContain('cherry')
      expect(items).not.toContain('apple')
      expect(items).not.toContain('grape')
    })

    test('prefix kind only returns items starting with pattern', () => {
      const results = matcher.matchLiteral('ap', 'prefix') as [string, number][]
      const items = results.map(([item]) => item)
      expect(items).toContain('apple')
      expect(items).toContain('apricot')
      expect(items).not.toContain('grape')
      expect(items).not.toContain('grapefruit')
    })

    test('postfix kind only returns items ending with pattern', () => {
      const results = matcher.matchLiteral('ry', 'postfix') as [string, number][]
      const items = results.map(([item]) => item)
      expect(items).toContain('cherry')
      expect(items).toContain('blueberry')
      expect(items).not.toContain('apple')
    })

    test('exact kind only returns exact matches', () => {
      const results = matcher.matchLiteral('apple', 'exact') as [string, number][]
      const items = results.map(([item]) => item)
      expect(items).toContain('apple')
      expect(items).not.toContain('apricot')
      expect(items).not.toContain('grapefruit')
    })

    test('returns empty array when nothing matches', () => {
      const results = matcher.matchLiteral('zzz') as [string, number][]
      expect(results).toEqual([])
    })

    test('exact kind returns empty array for non-existent item', () => {
      const results = matcher.matchLiteral('pineapple', 'exact') as [string, number][]
      expect(results).toEqual([])
    })

    test('results are sorted by score descending', () => {
      const results = matcher.matchLiteral('grape') as [string, number][]
      const scores = results.map(([, score]) => score)
      for (let i = 1; i < scores.length; i++) {
        expect(scores[i - 1]).toBeGreaterThanOrEqual(scores[i])
      }
    })

    describe('spaces are part of the needle', () => {
      let spaced: NucleoMatcher

      beforeEach(() => {
        spaced = new NucleoMatcher(['foo', 'bar', 'foo bar', 'foo bar baz', 'bar foo', 'foo\\ bar'])
      })

      afterEach(() => {
        spaced.free()
      })

      const items = (results: unknown) => (results as [string, number][]).map(([item]) => item)

      test('exact matches the whole text including the space', () => {
        expect(items(spaced.matchLiteral('foo bar', 'exact'))).toEqual(['foo bar'])
      })

      test('prefix matches items that start with the whole text', () => {
        expect(items(spaced.matchLiteral('foo bar', 'prefix')).sort()).toEqual(['foo bar', 'foo bar baz'])
      })

      test('fuzzy keeps the words in order instead of matching them separately', () => {
        const results = items(spaced.matchLiteral('foo bar'))
        expect(results).toContain('foo bar')
        expect(results).not.toContain('bar foo')
      })

      test('a backslash before a space is matched as is', () => {
        expect(items(spaced.matchLiteral('foo\\ bar', 'exact'))).toEqual(['foo\\ bar'])
      })

      test('Indices and Indexed variants use the same needle', () => {
        expect(spaced.matchLiteralIndices('foo bar', 'exact')).toEqual([['foo bar', expect.any(Number), [0, 1, 2, 3, 4, 5, 6]]])
        expect(Array.from(spaced.matchLiteralIndexed('foo bar', 'exact').indices)).toEqual([2])
      })

      test('an empty pattern still returns every item with score 0', () => {
        expect(spaced.matchLiteral('', 'exact')).toEqual([
          ['foo', 0], ['bar', 0], ['foo bar', 0], ['foo bar baz', 0], ['bar foo', 0], ['foo\\ bar', 0],
        ])
        expect(spaced.matchLiteral('', 'exact', { maxResults: 2 })).toEqual([['foo', 0], ['bar', 0]])
      })
    })
  })

  describe('matchPattern', () => {
    let matcher: NucleoMatcher

    beforeEach(() => {
      matcher = new NucleoMatcher(FRUITS)
    })

    afterEach(() => {
      matcher.free()
    })

    test('basic fuzzy match returns [item, score] pairs', () => {
      const results = matcher.matchPattern('ap') as [string, number][]
      expect(results.length).toBeGreaterThan(0)
      const [item, score] = results[0]
      expect(typeof item).toBe('string')
      expect(typeof score).toBe('number')
    })

    test('^ prefix syntax matches only items starting with pattern', () => {
      const results = matcher.matchPattern('^ap') as [string, number][]
      const items = results.map(([item]) => item)
      expect(items).toContain('apple')
      expect(items).toContain('apricot')
      expect(items).not.toContain('grape')
    })

    test('$ postfix syntax matches only items ending with pattern', () => {
      const results = matcher.matchPattern('ry$') as [string, number][]
      const items = results.map(([item]) => item)
      expect(items).toContain('cherry')
      expect(items).toContain('blueberry')
      expect(items).not.toContain('apple')
    })

    test("' quote forces substring match", () => {
      const results = matcher.matchPattern("'erry") as [string, number][]
      const items = results.map(([item]) => item)
      expect(items).toContain('blueberry')
      expect(items).toContain('cherry')
      expect(items).not.toContain('apple')
    })

    test('! negation excludes matching items', () => {
      const all = matcher.matchPattern('') as [string, number][]
      const negated = matcher.matchPattern('!apple') as [string, number][]
      const negatedItems = negated.map(([item]) => item)
      expect(negatedItems).not.toContain('apple')
      expect(negated.length).toBeLessThan(all.length)
    })

    test('returns empty array when nothing matches', () => {
      const results = matcher.matchPattern('^zzz') as [string, number][]
      expect(results).toEqual([])
    })

    test('results are sorted by score descending', () => {
      const results = matcher.matchPattern('ap') as [string, number][]
      const scores = results.map(([, score]) => score)
      for (let i = 1; i < scores.length; i++) {
        expect(scores[i - 1]).toBeGreaterThanOrEqual(scores[i])
      }
    })
  })

  describe('matchLiteralIndices', () => {
    let matcher: NucleoMatcher

    beforeEach(() => {
      matcher = new NucleoMatcher(FRUITS)
    })

    afterEach(() => {
      matcher.free()
    })

    test('returns [item, score, indices] triples', () => {
      const results = matcher.matchLiteralIndices('apple', 'exact') as [string, number, number[]][]
      expect(results.length).toBeGreaterThan(0)
      const [item, score, indices] = results[0]
      expect(typeof item).toBe('string')
      expect(typeof score).toBe('number')
      expect(Array.isArray(indices)).toBe(true)
    })

    test('indices are within bounds of the matched item', () => {
      const results = matcher.matchLiteralIndices('ap') as [string, number, number[]][]
      for (const [item, , indices] of results) {
        for (const idx of indices) {
          expect(idx).toBeGreaterThanOrEqual(0)
          expect(idx).toBeLessThan(item.length)
        }
      }
    })

    test('returns same items and scores as matchLiteral', () => {
      const plain = matcher.matchLiteral('ap') as [string, number][]
      const withIndices = matcher.matchLiteralIndices('ap') as [string, number, number[]][]
      expect(withIndices.map(([i, s]) => [i, s])).toEqual(plain)
    })

    test('returns empty array when nothing matches', () => {
      const results = matcher.matchLiteralIndices('zzz')
      expect(results).toEqual([])
    })
  })

  describe('matchPatternIndices', () => {
    let matcher: NucleoMatcher

    beforeEach(() => {
      matcher = new NucleoMatcher(FRUITS)
    })

    afterEach(() => {
      matcher.free()
    })

    test('returns [item, score, indices] triples', () => {
      const results = matcher.matchPatternIndices('apple') as [string, number, number[]][]
      expect(results.length).toBeGreaterThan(0)
      const [item, score, indices] = results[0]
      expect(typeof item).toBe('string')
      expect(typeof score).toBe('number')
      expect(Array.isArray(indices)).toBe(true)
    })

    test('indices are within bounds of the matched item', () => {
      const results = matcher.matchPatternIndices('ap') as [string, number, number[]][]
      for (const [item, , indices] of results) {
        for (const idx of indices) {
          expect(idx).toBeGreaterThanOrEqual(0)
          expect(idx).toBeLessThan(item.length)
        }
      }
    })

    test('returns same items and scores as matchPattern', () => {
      const plain = matcher.matchPattern('ap') as [string, number][]
      const withIndices = matcher.matchPatternIndices('ap') as [string, number, number[]][]
      expect(withIndices.map(([i, s]) => [i, s])).toEqual(plain)
    })

    test('returns empty array when nothing matches', () => {
      const results = matcher.matchPatternIndices('^zzz')
      expect(results).toEqual([])
    })
  })

  describe('highlight indices are UTF-16 positions', () => {
    const indicesOf = (item: string, needle: string) => {
      const matcher = new NucleoMatcher([item])
      const pattern = matcher.matchPatternIndices(needle) as [string, number, number[]][]
      const literal = matcher.matchLiteralIndices(needle) as [string, number, number[]][]
      matcher.free()
      expect(literal[0][2]).toEqual(pattern[0][2])
      return pattern[0][2]
    }

    test('emoji (surrogate pair)', () => {
      const indices = indicesOf('😀abc', 'abc')
      expect(indices).toEqual([2, 3, 4])
      expect('😀abc'.slice(indices[0])).toBe('abc')
    })

    test('combining accent', () => {
      expect(indicesOf('e\u0301x', 'x')).toEqual([2])
    })

    test('CRLF', () => {
      expect(indicesOf('a\r\nb', 'b')).toEqual(['a\r\nb'.indexOf('b')])
      // Non-ASCII, so `\r\n` is one grapheme of two UTF-16 units.
      expect(indicesOf('😀\r\nb', 'b')).toEqual([4])
    })

    test('ASCII items are unchanged', () => {
      expect(indicesOf('xabc', 'abc')).toEqual([1, 2, 3])
    })
  })

  describe('score', () => {
    let matcher: NucleoMatcher

    beforeEach(() => {
      matcher = new NucleoMatcher([])
    })

    afterEach(() => {
      matcher.free()
    })

    test('returns a number for a matching haystack', () => {
      const result = matcher.score('apple', 'apple')
      expect(typeof result).toBe('number')
    })

    test('returns undefined for a non-matching haystack', () => {
      const result = matcher.score('^zzz', 'apple')
      expect(result).toBeUndefined()
    })

    test('exact match scores higher than fuzzy partial match', () => {
      const exact = matcher.score('apple', 'apple') as number
      const partial = matcher.score('apple', 'pineapple') as number
      expect(exact).toBeGreaterThan(partial)
    })

    test('works independently of stored items', () => {
      const matcherWithItems = new NucleoMatcher(FRUITS)
      const scoreA = matcher.score('grape', 'grape') as number
      const scoreB = matcherWithItems.score('grape', 'grape') as number
      expect(scoreA).toBe(scoreB)
      matcherWithItems.free()
    })
  })

  describe('setItems', () => {
    let matcher: NucleoMatcher

    beforeEach(() => {
      matcher = new NucleoMatcher(FRUITS)
    })

    afterEach(() => {
      matcher.free()
    })

    test('replaces stored items', () => {
      matcher.setItems(['mango', 'melon', 'papaya'])
      const results = matcher.matchLiteral('mango', 'exact') as [string, number][]
      expect(results.map(([item]) => item)).toContain('mango')
    })

    test('old items are no longer returned after setItems', () => {
      matcher.setItems(['mango', 'melon', 'papaya'])
      const results = matcher.matchLiteral('apple', 'exact') as [string, number][]
      expect(results).toEqual([])
    })

    test('can set an empty list', () => {
      matcher.setItems([])
      const results = matcher.matchLiteral('apple') as [string, number][]
      expect(results).toEqual([])
    })
  })

  describe('caseMatching option', () => {
    test('ignore: matches regardless of case (default)', () => {
      const matcher = new NucleoMatcher(FRUITS, { caseMatching: 'ignore' })
      const lower = matcher.matchLiteral('Apple', 'exact') as [string, number][]
      expect(lower.map(([item]) => item)).toContain('apple')
      matcher.free()
    })

    test('respect: uppercase pattern does not match lowercase item', () => {
      const matcher = new NucleoMatcher(FRUITS, { caseMatching: 'respect' })
      const results = matcher.matchLiteral('Apple', 'exact') as [string, number][]
      expect(results.map(([item]) => item)).not.toContain('apple')
      matcher.free()
    })

    test('respect: lowercase pattern matches lowercase item', () => {
      const matcher = new NucleoMatcher(FRUITS, { caseMatching: 'respect' })
      const results = matcher.matchLiteral('apple', 'exact') as [string, number][]
      expect(results.map(([item]) => item)).toContain('apple')
      matcher.free()
    })

    test('smart: uppercase pattern is case-sensitive', () => {
      const matcher = new NucleoMatcher(FRUITS, { caseMatching: 'smart' })
      const results = matcher.matchLiteral('Apple', 'exact') as [string, number][]
      expect(results.map(([item]) => item)).not.toContain('apple')
      matcher.free()
    })

    test('smart: lowercase pattern is case-insensitive', () => {
      const matcher = new NucleoMatcher(['Apple', 'APPLE', 'apple'], { caseMatching: 'smart' })
      const results = matcher.matchLiteral('apple', 'exact') as [string, number][]
      expect(results.length).toBe(3)
      matcher.free()
    })

    test('per-call caseMatching overrides constructor default', () => {
      const matcher = new NucleoMatcher(FRUITS, { caseMatching: 'respect' })
      const results = matcher.matchLiteral('Apple', 'exact', { caseMatching: 'ignore', normalization: undefined }) as [string, number][]
      expect(results.map(([item]) => item)).toContain('apple')
      matcher.free()
    })
  })

  describe('matchPaths option', () => {
    test('treats path separators as word boundaries', () => {
      const matcher = new NucleoMatcher(PATHS, { matchPaths: true })
      const results = matcher.matchLiteral('Button') as [string, number][]
      const items = results.map(([item]) => item)
      expect(items).toContain('src/components/Button.tsx')
      matcher.free()
    })
  })

  describe('edge cases', () => {
    test('empty items list returns empty results', () => {
      const matcher = new NucleoMatcher([])
      const results = matcher.matchLiteral('apple')
      expect(results).toEqual([])
      matcher.free()
    })

    test('single-character pattern works', () => {
      const matcher = new NucleoMatcher(FRUITS)
      const results = matcher.matchLiteral('a') as [string, number][]
      expect(results.length).toBeGreaterThan(0)
      matcher.free()
    })

    test('handles unicode items', () => {
      const items = ['café', 'naïve', 'résumé', 'plain']
      const matcher = new NucleoMatcher(items)
      const results = matcher.matchLiteral('cafe') as [string, number][]
      expect(results.length).toBeGreaterThan(0)
      matcher.free()
    })

    test('substring matches at the very end of non-ASCII items', () => {
      const items = ['éabc', '😀abc', 'ä abc', 'abcé', 'ab']
      const matcher = new NucleoMatcher(items)
      const literal = (matcher.matchLiteral('abc', 'substring') as [string, number][]).map(([item]) => item)
      const pattern = (matcher.matchPattern("'abc") as [string, number][]).map(([item]) => item)
      matcher.free()
      for (const found of [literal, pattern]) {
        expect(found.sort()).toEqual(['éabc', '😀abc', 'ä abc', 'abcé'].sort())
      }
    })

    test('Symbol.dispose frees the matcher', () => {
      expect(() => {
        const matcher = new NucleoMatcher(FRUITS)
        matcher[Symbol.dispose]()
      }).not.toThrow()
    })
  })

  describe('maxResults option', () => {
    let matcher: NucleoMatcher

    beforeEach(() => {
      matcher = new NucleoMatcher(FRUITS)
    })

    afterEach(() => {
      matcher.free()
    })

    test('matchLiteral caps to top K in score-descending order', () => {
      const k = 2
      const capped = matcher.matchLiteral('ap', undefined, { maxResults: k }) as [string, number][]
      expect(capped.length).toBe(k)
      for (let i = 1; i < capped.length; i++) {
        expect(capped[i - 1][1]).toBeGreaterThanOrEqual(capped[i][1])
      }
    })

    test('matchLiteral top-K equals prefix of unbounded result', () => {
      const full = matcher.matchLiteral('ap') as [string, number][]
      const k = Math.min(2, full.length)
      const capped = matcher.matchLiteral('ap', undefined, { maxResults: k }) as [string, number][]
      const cappedScores = capped.map(([, s]) => s).sort((a, b) => b - a)
      const fullTopScores = full.slice(0, k).map(([, s]) => s).sort((a, b) => b - a)
      expect(cappedScores).toEqual(fullTopScores)
    })

    test('matchPattern caps to top K', () => {
      const capped = matcher.matchPattern('ap', { maxResults: 1 }) as [string, number][]
      expect(capped.length).toBe(1)
    })

    test('matchPatternIndices caps to top K', () => {
      const capped = matcher.matchPatternIndices('ap', { maxResults: 2 }) as [string, number, number[]][]
      expect(capped.length).toBe(2)
      for (let i = 1; i < capped.length; i++) {
        expect(capped[i - 1][1]).toBeGreaterThanOrEqual(capped[i][1])
      }
    })

    test('matchLiteralIndices caps to top K', () => {
      const capped = matcher.matchLiteralIndices('ap', undefined, { maxResults: 2 }) as [string, number, number[]][]
      expect(capped.length).toBe(2)
    })

    test('maxResults: 0 returns empty array', () => {
      const results = matcher.matchLiteral('ap', undefined, { maxResults: 0 }) as [string, number][]
      expect(results).toEqual([])
    })

    test('maxResults greater than haystack returns full result', () => {
      const full = matcher.matchLiteral('ap') as [string, number][]
      const capped = matcher.matchLiteral('ap', undefined, { maxResults: 999 }) as [string, number][]
      expect(capped.length).toBe(full.length)
    })

    test('empty pattern with maxResults returns first K items with score 0', () => {
      const k = 3
      const capped = matcher.matchPattern('', { maxResults: k }) as [string, number][]
      expect(capped.length).toBe(k)
      expect(capped.map(([item]) => item)).toEqual(FRUITS.slice(0, k))
      expect(capped.every(([, s]) => s === 0)).toBe(true)
    })
  })

  describe('deterministic tie-break', () => {
    test('orders tied scores by input index', () => {
      const items = ['a/x', 'b/x', 'c/x']
      const matcher = new NucleoMatcher(items)
      const { indices, scores } = matcher.matchPatternIndexed('x') as { indices: Uint32Array; scores: Uint32Array }
      expect(new Set(scores).size).toBe(1)
      expect([...indices]).toEqual([0, 1, 2])
      matcher.free()
    })

    test('matchPattern returns tied items in input order', () => {
      const items = ['a/x', 'b/x', 'c/x']
      const matcher = new NucleoMatcher(items)
      const results = matcher.matchPattern('x') as [string, number][]
      const resultItems = results.map(([item]) => item)
      expect(resultItems).toEqual(['a/x', 'b/x', 'c/x'])
      matcher.free()
    })

    test('matchLiteral returns tied items in input order', () => {
      const items = ['a/x', 'b/x', 'c/x']
      const matcher = new NucleoMatcher(items)
      const results = matcher.matchLiteral('x') as [string, number][]
      const resultItems = results.map(([item]) => item)
      expect(resultItems).toEqual(['a/x', 'b/x', 'c/x'])
      matcher.free()
    })

    test('matchPatternIndices returns tied items in input order', () => {
      const items = ['a/x', 'b/x', 'c/x']
      const matcher = new NucleoMatcher(items)
      const results = matcher.matchPatternIndices('x') as [string, number, number[]][]
      const resultItems = results.map(([item]) => item)
      expect(resultItems).toEqual(['a/x', 'b/x', 'c/x'])
      matcher.free()
    })
  })

  describe('indexed match methods', () => {
    let matcher: NucleoMatcher

    beforeEach(() => {
      matcher = new NucleoMatcher(FRUITS)
    })

    afterEach(() => {
      matcher.free()
    })

    test('matchPatternIndexed returns Uint32Array indices + scores', () => {
      const result = matcher.matchPatternIndexed('ap') as { indices: Uint32Array; scores: Uint32Array }
      expect(result.indices).toBeInstanceOf(Uint32Array)
      expect(result.scores).toBeInstanceOf(Uint32Array)
      expect(result.indices.length).toBe(result.scores.length)
      expect(result.indices.length).toBeGreaterThan(0)
    })

    test('matchPatternIndexed indices map back to FRUITS items matching matchPattern', () => {
      const indexed = matcher.matchPatternIndexed('ap') as { indices: Uint32Array; scores: Uint32Array }
      const reference = matcher.matchPattern('ap') as [string, number][]
      const indexedItems = Array.from(indexed.indices).map((i) => FRUITS[i])
      const indexedScores = Array.from(indexed.scores)
      expect(indexedItems).toEqual(reference.map(([item]) => item))
      expect(indexedScores).toEqual(reference.map(([, s]) => s))
    })

    test('matchLiteralIndexed honors AtomKind', () => {
      const result = matcher.matchLiteralIndexed('ap', 'prefix') as { indices: Uint32Array; scores: Uint32Array }
      const items = Array.from(result.indices).map((i) => FRUITS[i])
      expect(items).toContain('apple')
      expect(items).toContain('apricot')
      expect(items).not.toContain('grape')
    })

    test('matchPatternIndexed honors maxResults', () => {
      const result = matcher.matchPatternIndexed('ap', { maxResults: 2 }) as { indices: Uint32Array; scores: Uint32Array }
      expect(result.indices.length).toBe(2)
      expect(result.scores.length).toBe(2)
    })

    test('matchLiteralIndexed returns empty typed arrays when nothing matches', () => {
      const result = matcher.matchLiteralIndexed('zzz') as { indices: Uint32Array; scores: Uint32Array }
      expect(result.indices.length).toBe(0)
      expect(result.scores.length).toBe(0)
    })
  })

  describe('invalid input', () => {
    let matcher: NucleoMatcher

    beforeEach(() => {
      matcher = new NucleoMatcher(FRUITS)
    })

    afterEach(() => {
      matcher.free()
    })

    // biome-ignore lint/suspicious/noExplicitAny: deliberately passing values the types forbid
    const bad = (v: unknown) => v as any

    test.each([
      ['negative maxResults', (m: NucleoMatcher) => m.matchPattern('ap', bad({ maxResults: -1 })), /options.*-1/],
      ['fractional maxResults', (m: NucleoMatcher) => m.matchLiteralIndexed('ap', 'fuzzy', bad({ maxResults: 1.5 })), /options.*1\.5/],
      ['unknown caseMatching', (m: NucleoMatcher) => m.score('ap', 'apple', bad({ caseMatching: 'Smart' })), /options.*Smart/],
      ['unknown normalization', (m: NucleoMatcher) => m.matchPatternIndices('ap', bad({ normalization: 'bogus' })), /options.*bogus/],
      ['unknown kind', (m: NucleoMatcher) => m.matchLiteral('ap', bad('nope')), /kind.*nope/],
      ['non-string items', (m: NucleoMatcher) => m.setItems(bad(['mango', 1])), /items/],
      ['non-string pattern', (m: NucleoMatcher) => m.matchLiteralIndices(bad(42)), /pattern.*42/],
      ['non-string haystack', (m: NucleoMatcher) => m.score('ap', bad(null)), /haystack/],
    ])('%s throws a clear error and leaves the matcher usable', (_, call, message) => {
      const before = matcher.matchPattern('ap')
      const beforeScore = matcher.score('ap', 'apple')

      expect(() => call(matcher)).toThrow(message)

      expect(matcher.matchPattern('ap')).toEqual(before)
      expect(matcher.score('ap', 'apple')).toBe(beforeScore)
    })
  })
})
