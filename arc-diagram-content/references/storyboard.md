# The storyboard

`storyboard.json` is the whole film: what is said, and what lights up on which word. [The example](../example/order/storyboard.json) uses every kind of scene. `charts` names any field, node or mark that is wrong.

## The film

- `voice`: `studio:<channel>` speaks through VoiceStudio with a voice from the `content-studio` repo (`studio:film-chalk` suits a product walkthrough). `kokoro:<voice>`, such as `kokoro:af_heart`, runs anywhere. `file:<recording>` uses a person's own reading of the exact script. All are free; don't add a paid one.
- `music`: `studio` is a quiet bed from the same repo, `file:<track>` is one the user has the rights to, and `none` is the default.
- `tempo`: 0.93 gives a fast voice room. `theme` and `mode` are those of the charts. `eyebrow` names the series, as in "State chart".

## Scenes

A scene with a `chart` walks through it. One with `lines` is a card, over the first chart: open on one that says what this is, and close on what it adds up to.

`say` is the narration. Put `{2}` before the word where beat 2 (or a card's line 2) should land. Beat 1 needs no mark if it starts the scene.

## Beats

- `show`: the nodes that come on, by their ids in the Mermaid source. Edges come on by themselves when both ends are on, so show a node when its arrow makes sense. `[*]` is a state diagram's start.
- `steps`: for a sequence diagram, the numbers of the messages, from 1. Their actors come on with them.
- `focus`: the node the camera and the ring go to, when it isn't the last one shown.
- `shot` and `label`: a picture and what it shows. It stays until the next one, so give a beat a new picture as soon as the old one is no longer true.

## Writing it

- Say what a person does and what changes. Don't read the labels aloud: they are on screen.
- Two to five short sentences a chart. Each is a caption, so at most 165 characters. At about 2.4 words a second, 60 to 90 seconds suits most subjects.
- Two things named in one breath are one beat that shows both. A beat needs about a second.
- Write numbers and names as they are said. If the voice stumbles on a word, respell it in `say`, and check the caption still reads well.
- Claim only what the source shows. A number on a closing card needs a source like any other.
