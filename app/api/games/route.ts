// POST /api/games  { title, nominees: string[8], draftId? } → { id }
// Saves a game when someone hits Start Game on the Create page. From a draft (Nuthouse's AI form),
// the draft becomes the started game, keeping what the AI first suggested; otherwise it's a new
// user entry with source "create".
import { clean, collections, json, overLimit, toId } from "@/lib/db"

export const runtime = "nodejs"

export async function POST(req: Request) {
  const site = req.headers.get("sec-fetch-site")
  if (site && site !== "same-origin") return json({ error: "Not allowed." }, 403)

  let body: { title?: unknown; nominees?: unknown; draftId?: unknown } = {}
  try {
    body = await req.json()
  } catch {
    /* validated below */
  }
  const title = clean(body.title, 60)
  const nominees = Array.isArray(body.nominees) ? body.nominees.map((n) => clean(n, 40)) : []
  if (!title || nominees.length !== 8 || nominees.some((n) => !n)) {
    return json({ error: "A game needs a title and eight contenders." }, 400)
  }

  try {
    const c = await collections()
    const ip = (req.headers.get("x-forwarded-for") ?? "unknown").split(",")[0].trim()
    if (await overLimit(c.rates, `games:ip:${ip}`, 30, 3600)) return json({ error: "Too many games from here." }, 429)

    const now = new Date()
    const draftId = toId(body.draftId)
    if (draftId) {
      const res = await c.games.findOneAndUpdate(
        { _id: draftId, status: "draft" },
        { $set: { title, nominees, status: "started", startedAt: now } },
        { returnDocument: "after" },
      )
      if (res) return json({ id: draftId.toHexString() })
    }
    const { insertedId } = await c.games.insertOne({
      title,
      nominees,
      status: "started",
      source: "create",
      createdAt: now,
      startedAt: now,
    })
    return json({ id: insertedId.toHexString() })
  } catch (e) {
    console.error("game save failed", e)
    return json({ error: "Couldn't save the game." }, 503)
  }
}
