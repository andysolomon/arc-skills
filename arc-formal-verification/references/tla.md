# TLA+ claims

The tool runs TLC 1.7.4 and writes the config itself. The spec must define `Spec`, and `claim.json` names the constants and properties.

## Model

1. List what can be different between two moments: the fields of the model, rows, locks, messages in the air, timers. Those are the variables. Use the code's names.
2. Write one action for each indivisible step. Find the edges by asking where another process could act: an `await`, a transaction's commit, a reply. Two statements with an `await` between them are two actions.
3. Add the world: `LosePost`, `ServerStores`, `Crash`, `Expire`. A lost reply is the server's step without the client's. A message that the client gave up on can still arrive.
4. `Next` is a list of named actions, with each `\E k \in Keys :` in `Next` around one action, so that TLC counts each by name.
5. Keep a counter bounded by the guard that the code has. Where the code has none, bound it with a constant and say so in `bounds`. Then check that the bound does not stop a step the code would take.

```
Spec == Init /\ [][Next]_vars /\ Fairness
```

Leave `Fairness` out unless there is a temporal property. Give `WF_vars` to a step that must happen once it stays possible, and `SF_vars` to one that must happen when it keeps becoming possible. Write each as an assumption: "every request ends". Never give fairness to a person's choice, such as a click on Retry.

## Properties

- **Invariant**: true in every state. "Stored at most once": `\A k \in Keys : stored[k] <= 1`.
- **Temporal**: something happens in the end. `phase[k] = "Saving" ~> phase[k] # "Saving"`. Each is checked in its own run.
- State what the user would see go wrong, not how the code prevents it. `Saving => lockHeld` repeats the code. `two people never hold one seat` is the promise.
- A property over an empty set always holds. `reaches` proves that the interesting states happen: the save that failed but was stored, the retry that overtakes. Put brackets around a quantifier (`(\E k \in Keys : x) /\ y`), which otherwise takes in the rest of the line. A state that is true at the start is refused.

Useful when a run fails:

| What you see | What to try |
|---|---|
| a step can never happen | its guard is wrong, or the bounds are too small for it |
| thousands of states grow to millions | fewer keys before shorter lives. Two of each thing finds most bugs. Drop variables that no property and no guard reads |
| a temporal property fails in a loop | a step that the network, a timer or another process must take in the end has no fairness, or the code can wait for ever |
| the counterexample does not say who acts | put the actor in the action's name or in a variable |
| it passes at once | look at `reaches`, and at the number of states |
| `cannot read the value` | keep to numbers, strings, booleans, sets, sequences, records and functions in variables |

## Bridge

The `EDGES` file holds every step. For each:

1. Build the code's own state from `from`.
2. Send the code what the action stands for: the message, the request, the call.
3. Turn the code's new state back into the model's form and compare it with `to`, with the commands it started.

Then check the other direction. For each state, send each thing that a person, a timer or the network can send there. Where the model has no such step, the code must change nothing.

States that differ only in what the code can't see give the same comparison: skip repeats. Steps of a server or a queue are compared in the same way, with the real handler on an in-memory store. When the state machine is spread over code that can't be built in a given state, run whole traces instead: each line of `WALKS` is a path from a first state, and together they take every step. Drive the code through each from empty, and compare after every step.

For code that does its steps inside database transactions or requests, put a gate before each step. Wrap the database client and the fetch so that a call waits until the walk reaches its step. Then a walk decides the order, and a call that should wait for a lock must be seen to wait. Use a real database of the same kind, one schema or database per walk, and end what you started when `SIGTERM` comes, since the tool stops a bridge at `timeout`. Steps with the same kind of state in different walks give the same comparison. Say in `bounds` which you left out.

What the model calls a failure must fail in the code at that point too, halfway through a transaction, not only before or after it.

[The example's bridge](../example/claims/note-saved-once/bridge.mjs) does all of this for a pure `update`, a retrying request and a Worker with SQLite.
