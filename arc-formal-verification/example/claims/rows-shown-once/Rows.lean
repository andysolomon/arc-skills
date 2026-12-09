/-! Which rows the notes list shows. A row is named by its id: a pending row's request id is the saved note's id. -/

structure Pending where
  id : Nat
  saving : Bool
deriving Repr, DecidableEq

/-- The pending rows that stay when a list load arrives. -/
def keep (pending : List Pending) (notes : List Nat) : List Pending :=
  pending.filter fun p => p.saving || !notes.contains p.id

def ids (pending : List Pending) : List Nat := pending.map (·.id)

/-- The rows on the screen, in order. -/
def shown (pending : List Pending) (notes : List Nat) : List Nat :=
  ids pending ++ notes.filter fun n => !(ids pending).contains n

/-- No row is on the screen twice. -/
theorem shown_once (pending : List Pending) (notes : List Nat)
    (hp : (ids pending).Nodup) (hn : notes.Nodup) : (shown pending notes).Nodup := by
  unfold shown
  rw [List.nodup_append]
  refine ⟨hp, hn.filter _, ?_⟩
  intro a ha b hb hab
  subst hab
  simp [List.mem_filter] at hb
  exact hb.2 ha

/-- Every loaded note and every pending row is on the screen. -/
theorem none_hidden (pending : List Pending) (notes : List Nat) (n : Nat)
    (h : n ∈ notes ∨ n ∈ ids pending) : n ∈ shown pending notes := by
  unfold shown
  simp only [List.mem_append, List.mem_filter]
  by_cases hp : n ∈ ids pending
  · exact Or.inl hp
  · exact Or.inr ⟨h.resolve_right hp, by simp [hp]⟩

/-- A list load takes no pending row off the screen: it stays pending or is in the list. -/
theorem load_hides_none (pending : List Pending) (notes : List Nat) (n : Nat)
    (h : n ∈ ids pending) : n ∈ shown (keep pending notes) notes := by
  apply none_hidden
  by_cases hn : n ∈ notes
  · exact Or.inl hn
  · refine Or.inr ?_
    unfold ids keep at *
    obtain ⟨p, hp, rfl⟩ := List.mem_map.mp h
    exact List.mem_map.mpr ⟨p, List.mem_filter.mpr ⟨hp, by simp [hn]⟩, rfl⟩

/-- A list load never makes two rows out of one. -/
theorem load_keeps_once (pending : List Pending) (notes : List Nat)
    (hp : (ids pending).Nodup) : (ids (keep pending notes)).Nodup := by
  unfold ids keep at *
  exact hp.sublist (List.Sublist.map _ List.filter_sublist)

/-- For the bridge: reads "1s 2f|2 3" and prints the rows before and after the load. -/
def parse (line : String) : List Pending × List Nat :=
  let words (s : String) := (s.splitOn " ").filter (· ≠ "")
  match line.splitOn "|" with
  | [p, n] => ((words p).map fun w => ⟨(w.dropEnd 1).toNat!, w.endsWith "s"⟩, (words n).map String.toNat!)
  | _ => ([], [])

partial def loop (input : IO.FS.Stream) : IO Unit := do
  let line ← input.getLine
  if line.isEmpty then return
  let (pending, notes) := parse line.trimAscii.toString
  let after := keep pending notes
  IO.println s!"{shown pending notes} {ids after} {shown after notes}"
  loop input

def main : IO Unit := do loop (← IO.getStdin)
