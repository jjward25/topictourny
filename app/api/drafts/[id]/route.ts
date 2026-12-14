// GET /api/drafts/:id → { title, nominees }  a bracket draft, to fill in the Create page.
import { collections, json, toId } from "@/lib/db"

export const runtime = "nodejs"

export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const id = toId((await params).id)
  if (!id) return json({ error: "That bracket link isn't right." }, 400)
  try {
    const c = await collections()
    const doc = await c.games.findOne({ _id: id }, { projection: { title: 1, nominees: 1 } })
    if (!doc) return json({ error: "That bracket couldn't be found." }, 404)
    return json({ title: doc.title, nominees: doc.nominees })
  } catch (e) {
    console.error("draft load failed", e)
    return json({ error: "Couldn't load that bracket right now." }, 503)
  }
}
