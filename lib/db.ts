// The game's database (MONGODB_URI / MONGODB_DB=topictourny), shared with the Nuthouse Media site.
// `games`: every bracket. Drafts are AI-made: from Nuthouse's "What do you want to debate?" form
// (source "nuthouse") or the Create page's chat box (source "chat");
// a game becomes "started" when someone hits Start Game on the Create page. `rates`: request limits.
import { MongoClient, ObjectId, type Collection } from "mongodb"

export interface GameDoc {
  _id?: ObjectId
  title: string
  nominees: string[]
  status: "draft" | "started"
  source: "nuthouse" | "create" | "chat"
  topic?: string
  ai?: { title: string; nominees: string[]; model: string; named?: string[]; citations?: number }
  createdAt: Date
  startedAt?: Date
}

interface RateDoc {
  _id: string
  count: number
  expiresAt: Date
}

let clientPromise: Promise<MongoClient> | null = null
let indexes: Promise<unknown> | null = null

export async function collections() {
  const uri = process.env.MONGODB_URI?.trim()
  if (!uri) throw new Error("MONGODB_URI is not set")
  clientPromise ??= new MongoClient(uri, { maxPoolSize: 5, serverSelectionTimeoutMS: 6000 }).connect().catch((e) => {
    clientPromise = null
    throw e
  })
  const db = (await clientPromise).db(process.env.MONGODB_DB?.trim() || "topictourny")
  const c = { games: db.collection<GameDoc>("games"), rates: db.collection<RateDoc>("rates") }
  indexes ??= Promise.all([
    c.rates.createIndex({ expiresAt: 1 }, { expireAfterSeconds: 0 }),
    c.games.createIndex({ status: 1, createdAt: -1 }),
  ]).catch((e) => {
    indexes = null
    throw e
  })
  await indexes
  return c
}

/** Counts a hit for `key`; true when it's over `limit` in the current fixed window. */
export async function overLimit(rates: Collection<RateDoc>, key: string, limit: number, windowSec: number) {
  const bucket = Math.floor(Date.now() / (windowSec * 1000))
  const doc = await rates.findOneAndUpdate(
    { _id: `${key}:${bucket}` },
    { $inc: { count: 1 }, $setOnInsert: { expiresAt: new Date((bucket + 1) * windowSec * 1000 + 60_000) } },
    { upsert: true, returnDocument: "after" },
  )
  return (doc?.count ?? 1) > limit
}

export const toId = (id: unknown) =>
  typeof id === "string" && /^[a-f0-9]{24}$/i.test(id) ? new ObjectId(id) : null

export const json = (body: unknown, status = 200) =>
  Response.json(body, { status, headers: { "cache-control": "no-store" } })

export const clean = (s: unknown, max: number) =>
  typeof s === "string" ? s.replace(/\s+/g, " ").trim().slice(0, max) : ""
