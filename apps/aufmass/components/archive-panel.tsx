"use client"

import { useCallback, useEffect, useState } from "react"
import { RotateCcw, Trash2 } from "lucide-react"
import { Button } from "@/components/ui/button"

type Entry = { id: string; date: string; endDate: string; team: string; kind: string; area: string; state: string; reason: string; user: string; at: string; files: number; withParent: string }

const day = (iso: string) => iso.slice(0, 10).split("-").reverse().join(".")
const kindName: Record<string, string> = { measurement: "Aufmaß", extra: "Mehraufwand", timesheet: "Stundenzettel" }

export function ArchivePanel({ projectId, canPurge, canRestore, refreshKey, onRestored }: { projectId: string; canPurge: boolean; canRestore: boolean; refreshKey: number; onRestored: () => Promise<unknown> | void }) {
  const [items, setItems] = useState<Entry[]>([])
  const [error, setError] = useState("")
  const [busy, setBusy] = useState(false)

  const load = useCallback(() => {
    fetch("/api/archive?project=" + encodeURIComponent(projectId))
      .then((r) => r.json() as Promise<{ archive?: Entry[]; error?: string }>)
      .then((j) => { if (j.error) throw Error(j.error); setItems(j.archive || []); setError("") })
      .catch((e: Error) => setError(e.message))
  }, [projectId])
  useEffect(load, [load, refreshKey])

  const title = (e: Entry) => `${kindName[e.kind] || "Aufmaß"} vom ${day(e.date)}${e.endDate && e.endDate !== e.date ? ` bis ${day(e.endDate)}` : ""} (${e.team || "ohne Team"})`
  const act = async (entry: Entry, action: "restore" | "purge") => {
    const linked = items.filter((i) => i.withParent === entry.id.slice(8)).length
    const text = action === "purge"
      ? `${title(entry)} endgültig löschen${linked ? ` (mit ${linked} verknüpftem Bericht)` : ""}? Das kann nicht rückgängig gemacht werden.`
      : `${title(entry)} wiederherstellen${linked ? ` (mit ${linked} verknüpftem Bericht)` : ""}?`
    if (!window.confirm(text)) return
    setBusy(true)
    try {
      const r = await fetch("/api/archive", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ projectId, id: entry.id, action }) })
      const j = await r.json() as { error?: string }
      if (j.error) throw Error(j.error)
      load()
      if (action === "restore") await onRestored()
    } catch (e) { setError((e as Error).message) } finally { setBusy(false) }
  }

  if (!items.length && !error) return null
  return (
    <details className="panel archive-panel">
      <summary>Archiv gelöschter Aufmaße ({items.length})</summary>
      <div className="padding">
        {error && <div className="message error" role="alert">{error}</div>}
        {items.map((e) => (
          <div className="archive-row" key={e.id}>
            <div>
              <strong>{title(e)}{e.withParent ? " · gehört zu einem gelöschten Aufmaß" : ""}</strong>
              <p>{e.reason}</p>
              <small>Gelöscht von {e.user} am {day(e.at)}{e.files ? ` · ${e.files} Anlage${e.files > 1 ? "n" : ""}` : ""}</small>
            </div>
            <div className="archive-actions">
              {canRestore && <Button variant="outline" disabled={busy} onClick={() => act(e, "restore")}><RotateCcw />Wiederherstellen</Button>}
              {canPurge && <Button variant="outline" disabled={busy} onClick={() => act(e, "purge")}><Trash2 />Endgültig löschen</Button>}
            </div>
          </div>
        ))}
        {!canPurge && items.length > 0 && <small>Endgültig löschen dürfen nur Planer und freigeschaltete Personen.</small>}
      </div>
    </details>
  )
}
