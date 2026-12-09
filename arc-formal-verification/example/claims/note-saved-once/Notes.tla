------------------------------- MODULE Notes -------------------------------
\* One person adds notes; the network may drop, delay and repeat what is sent.
\* Each key is one note: the request id the app mints before Add is pressed.
EXTENDS Naturals, FiniteSets
CONSTANTS Keys, Tries, None

VARIABLES
  unminted,  \* keys the browser has not made yet
  minting,   \* MintRequestId is running
  draftKey,  \* Model.draftRequestId
  phase,     \* Model.pending: the row's phase, or "gone" when there is no row
  tries,     \* posts the running SaveNote may still send
  wire,      \* how many copies of the post may still reach the server
  acked,     \* a 200 is on its way back
  stored,    \* how many rows the server keeps under the key
  list,      \* Model.notes, by tag
  loaded,    \* the notes in the last list the app was given
  answer     \* what the server read for the load in flight, or None

vars == <<unminted, minting, draftKey, phase, tries, wire, acked, stored, list, loaded, answer>>
Submitted == Keys \ (unminted \cup {draftKey})
OnServer == {k \in Keys : stored[k] > 0}
Loading == list \in {"Loading", "Refreshing"}

Init ==
  /\ unminted = Keys /\ minting = TRUE /\ draftKey = None
  /\ phase = [k \in Keys |-> "gone"] /\ tries = [k \in Keys |-> 0]
  /\ wire = [k \in Keys |-> 0] /\ acked = {} /\ stored = [k \in Keys |-> 0]
  /\ list = "Loading" /\ loaded = {} /\ answer = None

\* The app ---------------------------------------------------------------------
Minted(k) ==
  /\ minting /\ k \in unminted
  /\ unminted' = unminted \ {k} /\ minting' = FALSE /\ draftKey' = k
  /\ UNCHANGED <<phase, tries, wire, acked, stored, list, loaded, answer>>

Submit ==
  /\ draftKey # None
  /\ phase' = [phase EXCEPT ![draftKey] = "Saving"] /\ tries' = [tries EXCEPT ![draftKey] = Tries]
  /\ draftKey' = None /\ minting' = TRUE
  /\ UNCHANGED <<unminted, wire, acked, stored, list, loaded, answer>>

Retry(k) ==
  /\ phase[k] = "Failed"
  /\ phase' = [phase EXCEPT ![k] = "Saving"] /\ tries' = [tries EXCEPT ![k] = Tries]
  /\ UNCHANGED <<unminted, minting, draftKey, wire, acked, stored, list, loaded, answer>>

SaveSucceeded(k) ==
  /\ phase[k] = "Saving" /\ k \in acked
  /\ phase' = [phase EXCEPT ![k] = "Saved"]
  /\ tries' = [tries EXCEPT ![k] = 0] /\ acked' = acked \ {k}
  /\ UNCHANGED <<unminted, minting, draftKey, wire, stored, list, loaded, answer>>

\* The server may have stored the note: only the reply is known to be missing.
SaveFailed(k) ==
  /\ phase[k] = "Saving" /\ tries[k] < Tries
  /\ phase' = [phase EXCEPT ![k] = "Failed"]
  /\ tries' = [tries EXCEPT ![k] = 0] /\ acked' = acked \ {k}
  /\ UNCHANGED <<unminted, minting, draftKey, wire, stored, list, loaded, answer>>

Tick ==
  /\ ~Loading
  /\ list' = IF list = "Failure" THEN "Loading" ELSE "Refreshing"
  /\ answer' = None
  /\ UNCHANGED <<unminted, minting, draftKey, phase, tries, wire, acked, stored, loaded>>

FetchSucceeded ==
  /\ Loading /\ answer # None
  /\ list' = "Success" /\ loaded' = answer /\ answer' = None
  /\ phase' = [k \in Keys |-> IF phase[k] = "Saving" \/ k \notin answer THEN phase[k] ELSE "gone"]
  /\ UNCHANGED <<unminted, minting, draftKey, tries, wire, acked, stored>>

FetchFailed ==
  /\ Loading
  /\ list' = IF list = "Loading" THEN "Failure" ELSE "Stale"
  /\ answer' = None
  /\ UNCHANGED <<unminted, minting, draftKey, phase, tries, wire, acked, stored, loaded>>

\* The network and the server ----------------------------------------------------
SendPost(k) ==
  /\ phase[k] = "Saving" /\ tries[k] > 0 /\ wire[k] < Tries
  /\ tries' = [tries EXCEPT ![k] = @ - 1] /\ wire' = [wire EXCEPT ![k] = @ + 1]
  /\ UNCHANGED <<unminted, minting, draftKey, phase, acked, stored, list, loaded, answer>>

LosePost(k) ==
  /\ wire[k] > 0
  /\ wire' = [wire EXCEPT ![k] = @ - 1]
  /\ UNCHANGED <<unminted, minting, draftKey, phase, tries, acked, stored, list, loaded, answer>>

ServerStores(k) ==
  /\ wire[k] > 0
  /\ wire' = [wire EXCEPT ![k] = @ - 1]
  /\ stored' = [stored EXCEPT ![k] = IF @ = 0 THEN 1 ELSE @]
  /\ acked' = IF phase[k] = "Saving" THEN acked \cup {k} ELSE acked
  /\ UNCHANGED <<unminted, minting, draftKey, phase, tries, list, loaded, answer>>

ServerLists ==
  /\ Loading /\ answer = None
  /\ answer' = OnServer
  /\ UNCHANGED <<unminted, minting, draftKey, phase, tries, wire, acked, stored, list, loaded>>

Next ==
  \/ \E k \in Keys : Minted(k)
  \/ Submit
  \/ \E k \in Keys : Retry(k)
  \/ \E k \in Keys : SaveSucceeded(k)
  \/ \E k \in Keys : SaveFailed(k)
  \/ Tick
  \/ FetchSucceeded
  \/ FetchFailed
  \/ \E k \in Keys : SendPost(k)
  \/ \E k \in Keys : LosePost(k)
  \/ \E k \in Keys : ServerStores(k)
  \/ ServerLists

\* Every request ends, ticks keep coming, and loads do not fail for ever.
Fairness ==
  /\ WF_vars(Tick) /\ SF_vars(ServerLists) /\ SF_vars(FetchSucceeded)
  /\ \A k \in Keys : WF_vars(ServerStores(k) \/ LosePost(k)) /\ WF_vars(SendPost(k)) /\ WF_vars(SaveSucceeded(k)) /\ WF_vars(SaveFailed(k))

Spec == Init /\ [][Next]_vars /\ Fairness

\* Promises ------------------------------------------------------------------------
\* A note is stored at most once.
StoredOnce == \A k \in Keys : stored[k] <= 1
\* A submitted note is always on the screen, as an unsaved row or in the list.
NeverLost == \A k \in Submitted : phase[k] # "gone" \/ k \in loaded
\* A row that says "saved" is on the server.
SavedIsTrue == \A k \in Keys : phase[k] = "Saved" => stored[k] > 0
\* A submitted note does not say "saving" or "saved" for ever: it becomes an ordinary row, or offers Retry.
Settles == \A k \in Keys : phase[k] \in {"Saving", "Saved"} ~> phase[k] \in {"Failed", "gone"}
=============================================================================
