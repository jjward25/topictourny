"use client"

import { useEffect, useState } from "react"
import Link from "next/link"
import Image from "next/image"
import { useRouter } from "next/navigation"
import { Button } from "@/components/ui/button"

const inputClasses =
  "mt-1 block w-full px-4 py-2.5 bg-surface border border-white/10 rounded-xl text-foreground placeholder:text-muted/60 focus:outline-none focus:ring-2 focus:ring-gold/60 focus:border-gold/60 transition-colors"

export default function CreateGame() {
  const router = useRouter()
  const [title, setTitle] = useState("")
  const [seeds, setSeeds] = useState(Array(8).fill(""))
  // ?draft=<id>: a bracket the Nuthouse Media site drafted; fill it in to edit before starting.
  const [draftId, setDraftId] = useState<string | null>(null)
  const [draftState, setDraftState] = useState<"none" | "loading" | "loaded" | "error">("none")
  const [starting, setStarting] = useState(false)

  useEffect(() => {
    const id = new URLSearchParams(window.location.search).get("draft")
    if (!id || !/^[a-f0-9]{24}$/i.test(id)) return
    setDraftId(id)
    setDraftState("loading")
    fetch(`/api/drafts/${id}`, { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : Promise.reject()))
      .then((d: { title?: string; nominees?: string[] }) => {
        if (!d.title || !Array.isArray(d.nominees) || d.nominees.length !== 8) throw new Error()
        setTitle(d.title)
        setSeeds(d.nominees)
        setDraftState("loaded")
      })
      .catch(() => setDraftState("error"))
  }, [])

  const handleSeedChange = (index: number, value: string) => {
    const newSeeds = [...seeds]
    newSeeds[index] = value
    setSeeds(newSeeds)
  }

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!title || !seeds.every((seed) => seed.trim() !== "")) {
      alert("Please fill in all fields")
      return
    }
    setStarting(true)
    // Save the game (a draft becomes started); a failed save never blocks playing.
    try {
      const ctrl = new AbortController()
      const timer = setTimeout(() => ctrl.abort(), 4000)
      await fetch("/api/games", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ title: title.trim(), nominees: seeds.map((s) => s.trim()), draftId }),
        signal: ctrl.signal,
      }).finally(() => clearTimeout(timer))
    } catch {
      /* play anyway */
    }
    const game = { [title]: seeds }
    localStorage.setItem("customGame", JSON.stringify(game))
    router.push("/custom-game")
  }

  return (
    <div className="min-h-screen p-4">
      <div className="max-w-2xl mx-auto">
        <div className="text-center mb-8">
          <Link href="/" className="font-marquee text-2xl text-transparent bg-clip-text bg-gradient-to-r from-gold via-orange-400 to-secondary">
            Topic Tournaments
          </Link>
          <Image src="/bracket.png" width={128} height={128} className="mx-auto my-4" alt="logo" />
          <h2 className="font-display text-2xl font-semibold mb-2 text-gold">Create Your Own Game</h2>
          {draftState === "loading" && <p className="text-muted animate-pulse">Loading your bracket…</p>}
          {draftState === "loaded" && <p className="text-muted">Here are your contenders. Edit anything, then start.</p>}
          {draftState === "error" && <p className="text-muted">Couldn&apos;t load that bracket. Fill it in yourself below.</p>}
        </div>

        <form onSubmit={handleSubmit} className="space-y-6">
          <div>
            <label htmlFor="title" className="block text-sm font-medium text-muted">
              Game Title
            </label>
            <input
              type="text"
              id="title"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              className={inputClasses}
              required
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            {seeds.map((seed, index) => (
              <div key={index}>
                <label htmlFor={`seed-${index + 1}`} className="block text-sm font-medium text-muted">
                  Seed {index + 1}
                </label>
                <input
                  type="text"
                  id={`seed-${index + 1}`}
                  value={seed}
                  onChange={(e) => handleSeedChange(index, e.target.value)}
                  className={inputClasses}
                  required
                />
              </div>
            ))}
          </div>

          <Button type="submit" className="w-full" disabled={starting || draftState === "loading"}>
            {starting ? "Starting…" : "Start Game"}
          </Button>
        </form>
      </div>
    </div>
  )
}
