// Turns a chat message like "I think Pete Rose is the best baseball player ever, along with Babe Ruth"
// into an 8-entry bracket: the picks the player named, plus web-researched picks to fill the rest.
// Two passes: (1) research with web search and over-generate candidates, (2) a strict check that
// drops any candidate that isn't truly in the category (e.g. Applebee's for "fast food").
import type { TinfoilAI } from "tinfoil"

export const SUGGEST_MODEL = () => process.env.SUGGEST_MODEL?.trim() || "glm-5-3"

export type Suggestion = { title: string; topic: string; named: string[]; nominees: string[]; searched: boolean }

/** Collapses whitespace and, if too long, cuts at the last whole word that fits. */
export const tidy = (s: unknown, max: number) => {
  if (typeof s !== "string") return ""
  const t = s.replace(/\s+/g, " ").trim()
  if (t.length <= max) return t
  const cut = t.slice(0, max + 1)
  const space = cut.lastIndexOf(" ")
  return (space > max / 2 ? cut.slice(0, space) : t.slice(0, max)).replace(/[\s\-–—,:;]+$/, "")
}

const names = (v: unknown, max: number) =>
  Array.isArray(v) ? v.map((n) => tidy(n, 40)).filter(Boolean).slice(0, max) : []

const key = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, "")

/** The last {...} object in a reply, parsed, or null. */
function lastJson(text: string): Record<string, unknown> | null {
  const end = text.lastIndexOf("}")
  for (let start = text.lastIndexOf("{", end); start >= 0; start = text.lastIndexOf("{", start - 1)) {
    try {
      return JSON.parse(text.slice(start, end + 1)) as Record<string, unknown>
    } catch {
      /* widen to an earlier "{" */
    }
  }
  return null
}

const RESEARCH = `You help build an 8-entry debate bracket for a party game where friends argue which entry is the best (or worst) in a category.
The player writes a message naming the category and usually one or more of their own picks.

1. Work out the category exactly as the player means it (e.g. "best baseball player ever", "best fast food restaurant").
2. List the picks the player named, as short proper names, in the order they gave them.
3. Search the web to research strong entries for that category, then propose 12 more candidates, best first.

Rules for candidates:
- Every candidate MUST clearly and literally belong to the category. A person must actually have the stated profession or role; a place or product must truly be that type of thing. Near-misses are not allowed (e.g. for "fast food restaurants", Applebee's is a sit-down chain, so it does not belong).
- Mostly strong, well-known contenders. A few may be mildly controversial or niche picks with a real cult following, but only if a knowledgeable fan would genuinely argue for them.
- No duplicates of the player's picks. Short names only (max 4 words), no explanations.
- Nothing hateful or sexual, no private individuals.

Reply with JSON only, no other text:
{"title": "<short punchy bracket title, max 6 words>", "category": "<the category in plain words>", "named": ["..."], "candidates": ["..."]}`

const CHECK = `You are a strict fact checker for a debate bracket. Given a category and candidate entries, keep only the entries that clearly and literally belong to the category: the person really has that profession or role, the place or product really is that type of thing. Drop near-misses, wrong types, fictional entries in a real-world category, and anything you are not confident about.
Reply with JSON only: {"keep": ["<exact candidate text>", ...]} preserving the original order.`

/** Builds a bracket from the player's message. Throws on an unusable model reply. */
export async function suggestBracket(client: TinfoilAI, message: string): Promise<Suggestion> {
  const model = SUGGEST_MODEL()
  const research = await client.chat.completions.create({
    model,
    max_tokens: 4000,
    temperature: 0.7,
    messages: [
      { role: "system", content: RESEARCH },
      { role: "user", content: message },
    ],
    // Tinfoil's private web search (not in the OpenAI types).
    ...({ web_search_options: {} } as object),
  })
  const msg = research.choices?.[0]?.message
  // A JSON-only reply carries no citations, so tell a search by its results: they add thousands of
  // input tokens (the prompt alone is well under 1,000).
  const searched = (research.usage?.prompt_tokens ?? 0) > 2500
  const raw = lastJson(msg?.content ?? "")
  if (!raw) throw new Error("research reply had no JSON")

  const title = tidy(raw.title, 60)
  const topic = tidy(raw.category, 80) || title
  const named = [...new Map(names(raw.named, 8).map((n) => [key(n), n])).values()]
  const taken = new Set(named.map(key))
  const candidates = names(raw.candidates, 16).filter((c) => !taken.has(key(c)) && (taken.add(key(c)), true))
  if (!title) throw new Error("research reply had no title")

  const needed = 8 - named.length
  if (needed <= 0) return { title, topic, named, nominees: named.slice(0, 8), searched }

  const check = await client.chat.completions.create({
    model,
    max_tokens: 3000,
    temperature: 0,
    messages: [
      { role: "system", content: CHECK },
      { role: "user", content: JSON.stringify({ category: topic, candidates }) },
    ],
  })
  const kept = new Set(names(lastJson(check.choices?.[0]?.message?.content ?? "")?.keep, 16).map(key))
  const fill = candidates.filter((c) => kept.has(key(c))).slice(0, needed)
  if (fill.length < needed) throw new Error(`only ${fill.length} of ${needed} candidates passed the check`)

  return { title, topic, named, nominees: [...named, ...fill], searched }
}
