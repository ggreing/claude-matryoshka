# ComfyUI workflows

Four workflows Matryoshka runs on the ComfyUI of your own computer, each a ComfyUI workflow in API format. The three that make pictures are made of ComfyUI's built-in nodes only; the one that makes a shape needs one node pack.

| File | What it does | Models it needs |
|---|---|---|
| `sketch.json` | Words to a line sketch. | Any checkpoint in `models/checkpoints`. |
| `illustrate.json` | A sketch redrawn as an illustration that keeps its shapes. | Any checkpoint in `models/checkpoints`. |
| `texture.json` | Words to a flat surface picture. Matryoshka then makes it repeat without a seam, and the 3D kit reads its light and dark as relief. | Any checkpoint in `models/checkpoints`. |
| `shape.json` | A sketch and words to a 3D shape (a `.glb` file without colours). | The ComfyUI-TripoSG node pack and the TripoSG-scribble model (see below). |

What Matryoshka fills in before it runs one:

- every `LoadImage` gets the picture it uploaded;
- `{prompt}` and `{negative}` in any text are replaced;
- every `seed` and `noise_seed` gets a new number;
- `{model}` becomes the first model ComfyUI offers for that input (or the one named in `MATRYOSHKA_COMFY_MODEL`), and `{model:word}` the first whose file name contains the word.

## Check them on your computer

With ComfyUI running:

    node scripts/comfy-check.mjs            # does every node and model exist? nothing is drawn
    node scripts/comfy-check.mjs --run      # also runs each workflow once and times it

None of them could be run where they were written (it has no graphics card): they were checked against a stand-in. The check tells you whether your ComfyUI has every node and input they name, and `--run` whether each draws on your graphics card.

## Use your own

Put a workflow of your own in the project as `sketches/workflows/sketch.json`, `illustrate.json`, `texture.json` or `shape.json` (in ComfyUI: export in API format). It is used in place of the one here, and filled in the same way. It needs a `SaveImage` node, or for a shape a node that saves a `.glb`.

## What `shape.json` needs

`shape.json` runs TripoSG-scribble: a sketch and a few words become a 3D shape. It is the one workflow here that needs something installed into ComfyUI:

1. The node pack **ComfyUI-TripoSG** (`https://github.com/tungnguyensipher/ComfyUI-TripoSG`): clone it into ComfyUI's `custom_nodes` folder and install its `requirements.txt` with ComfyUI's Python, then restart ComfyUI.
2. The model downloads itself into `models/3D/TripoSG-scribble` the first time the workflow runs, so the first run takes long.

TripoSG's code and model weights are under the MIT licence. Its authors give 8 GB of graphics memory as the least it needs.

The sketch is a dark line drawing on white of one thing, whole and centred. `scribble_confidence` (0.3 here) is how closely the shape follows the lines: raise it when the shape ignores the sketch, lower it when a rough sketch gives a rough shape.

## Graphics memory

The picture workflows run with any checkpoint your card can hold. TripoSG needs 8 GB by its authors' word. It makes the shape only: the 3D kit gives it its surface (`grain`, or `skin` with a picture made by `texture.json`).
