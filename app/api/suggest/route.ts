// POST /api/suggest  { message } → { id, title, nominees }
// The Create page's chat box: "I think Pete Rose is the best baseball player ever, along with Babe Ruth".
// Keeps the picks the player named and fills the bracket to 8 with web-researched picks (Tinfoil, this
// game's own TINFOIL_API_KEY), saves it as a draft (source "chat") and returns it for editing. Start
// Game then turns the draft into the started game, like Nuthouse drafts.
// Limits live in the database so the cap on the key holds across server instances.
import { TinfoilAI } from "tinfoil"
import { collections, json, overLimit } from "@/lib/db"
import { SUGGEST_MODEL, suggestBracket, tidy } from "@/lib/suggest"

export const runtime = "nodejs"
export const maxDuration = 60

const PER_IP_HOUR = 8
const PER_DAY = 300

let client: TinfoilAI | null = null

export async function POST(req: Request) {
  const site = req.headers.get("sec-fetch-site")
  if (site && site !== "same-origin") return json({ error: "Not allowed." }, 403)

  const apiKey = process.env.TINFOIL_API_KEY?.trim()
  if (!apiKey || !process.env.MONGODB_URI?.trim()) return json({ error: "The bracket builder isn't set up yet." }, 503)

  let message = ""
  try {
    message = tidy(((await req.json()) as { message?: unknown }).message, 300)
  } catch {
    /* empty message error below */
  }
  if (message.length < 4) return json({ error: "Tell us your pick and what it's the best of." }, 400)

  let c: Awaited<ReturnType<typeof collections>>
  try {
    c = await collections()
    const ip = (req.headers.get("x-forwarded-for") ?? "unknown").split(",")[0].trim()
    if (await overLimit(c.rates, `suggest:ip:${ip}`, PER_IP_HOUR, 3600))
      return json({ error: "That's a lot of brackets! Try again in a bit." }, 429)
    if (await overLimit(c.rates, "suggest:all", PER_DAY, 86400))
      return json({ error: "Lots of brackets today. Try again tomorrow." }, 429)
  } catch (e) {
    console.error("suggest db failed", e)
    return json({ error: "The bracket builder is busy. Try again in a moment." }, 503) // can't check limits: don't spend the key
  }

  client ??= new TinfoilAI({ apiKey, maxRetries: 0 })
  let s: Awaited<ReturnType<typeof suggestBracket>>
  try {
    s = await suggestBracket(client, message)
  } catch (e) {
    console.error("suggest failed", e)
    return json({ error: "Couldn't build that bracket. Try saying it another way, or fill it in below." }, 502)
  }

  const { insertedId } = await c.games.insertOne({
    title: s.title,
    nominees: s.nominees,
    status: "draft",
    source: "chat",
    topic: message,
    ai: { title: s.title, nominees: s.nominees, model: SUGGEST_MODEL(), named: s.named, citations: s.citations },
    createdAt: new Date(),
  })
  return json({ id: insertedId.toHexString(), title: s.title, nominees: s.nominees })
}
