# ComfyUI workflows

Four workflows Matryoshka runs on the ComfyUI of your own computer. Each is a ComfyUI workflow in API format, made of ComfyUI's built-in nodes only: nothing has to be installed into ComfyUI besides the models.

| File | What it does | Models it needs |
|---|---|---|
| `sketch.json` | Words to a line sketch. | Any checkpoint in `models/checkpoints`. |
| `illustrate.json` | A sketch redrawn as an illustration that keeps its shapes. | Any checkpoint in `models/checkpoints`. |
| `texture.json` | Words to a flat surface picture. Matryoshka then makes it repeat without a seam, and the 3D kit reads its light and dark as relief. | Any checkpoint in `models/checkpoints`. |
| `shape.json` | A picture of one thing to a 3D shape (a `.glb` file without colours). | A Hunyuan3D 2 shape model in `models/checkpoints`, with `hunyuan3d` in its file name. |

What Matryoshka fills in before it runs one:

- every `LoadImage` gets the picture it uploaded;
- `{prompt}` and `{negative}` in any text are replaced;
- every `seed` and `noise_seed` gets a new number;
- `{model}` becomes the first model ComfyUI offers for that input (or the one named in `MATRYOSHKA_COMFY_MODEL`), and `{model:word}` the first whose file name contains the word.

## Check them on your computer

With ComfyUI running:

    node scripts/comfy-check.mjs            # does every node and model exist? nothing is drawn
    node scripts/comfy-check.mjs --run      # also runs each workflow once and times it

`shape.json` could not be run where it was written. The check tells you whether your ComfyUI has every node and input it names, and `--run` whether it makes a shape on your graphics card.

## Use your own

Put a workflow of your own in the project as `sketches/workflows/sketch.json`, `illustrate.json`, `texture.json` or `shape.json` (in ComfyUI: export in API format). It is used in place of the one here, and filled in the same way. It needs a `SaveImage` node, or for a shape a node that saves a `.glb`.

## Before you use `shape.json`: the model's licence

`shape.json` runs a Hunyuan3D 2 model. Tencent's community licence for Hunyuan3D says it does not apply in the European Union, the United Kingdom and South Korea: read the licence that comes with the model before you download or use it there. The workflow is kept as one way to make a shape, not as the recommended one; put a workflow of your own for another model in `sketches/workflows/shape.json`.

## Graphics memory

The picture workflows run with any checkpoint your card can hold. ComfyUI's documentation gives about 6 GB for a Hunyuan3D 2 shape and about 5 GB for the mini model; painting a texture onto the shape needs about 12 GB, which is why `shape.json` makes the shape only and the 3D kit gives it its surface.
