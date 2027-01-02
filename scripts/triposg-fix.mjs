#!/usr/bin/env node
// Makes the ComfyUI-TripoSG node pack start on a ComfyUI newer than the pack.
//
//   node scripts/triposg-fix.mjs "<ComfyUI>/custom_nodes/ComfyUI-TripoSG"
//
// The pack was last changed in July 2025 and names things the libraries of a newer ComfyUI no longer have.
// Each fix below is one small change to one of the pack's files, made once (running this again changes nothing).
// To undo them all: `git checkout .` in the pack's folder.
import fs from 'node:fs';
import path from 'node:path';

const FIXES = [
  {
    file: 'triposg/inference_utils.py',
    why: 'diso has to be compiled and is only used by the fast decoder, which the nodes leave off',
    done: /except ImportError:\r?\n\s+DiffDMC = None/,
    from: /^from diso import DiffDMC[ \t]*$/m,
    to: 'try:\n    from diso import DiffDMC\nexcept ImportError:\n    DiffDMC = None',
  },
  {
    file: 'triposg/models/autoencoders/autoencoder_kl_triposg.py',
    why: 'newer diffusers has no LayerNorm of its own; torch.nn.LayerNorm is the same layer',
    done: /^from torch\.nn import LayerNorm/m,
    from: /^from diffusers\.models\.normalization import FP32LayerNorm, LayerNorm[ \t]*$/m,
    to: 'from diffusers.models.normalization import FP32LayerNorm\nfrom torch.nn import LayerNorm',
  },
  {
    file: 'triposg/models/transformers/triposg_transformer.py',
    why: 'newer diffusers has no LayerNorm of its own; torch.nn.LayerNorm is the same layer',
    done: /^from torch\.nn import LayerNorm/m,
    from: /^(\s+FP32LayerNorm,)\r?\n\s+LayerNorm,\r?\n\)/m,
    to: '$1\n)\nfrom torch.nn import LayerNorm',
  },
  {
    file: 'partcrafter/models/transformers/partcrafter_transformer.py',
    why: 'newer diffusers has no LayerNorm of its own; torch.nn.LayerNorm is the same layer',
    done: /^from torch\.nn import LayerNorm/m,
    from: /^(\s+FP32LayerNorm,)\r?\n\s+LayerNorm,\r?\n\)/m,
    to: '$1\n)\nfrom torch.nn import LayerNorm',
  },
  {
    file: '__init__.py',
    why: 'newer diffusers only takes a model\'s parts from modules already loaded under the name the model gives',
    done: /Added by Matryoshka's triposg-fix/,
    from: /^from \.nodes import NODE_CLASS_MAPPINGS, NODE_DISPLAY_NAME_MAPPINGS[ \t]*$/m,
    to: 'from .nodes import NODE_CLASS_MAPPINGS, NODE_DISPLAY_NAME_MAPPINGS\n\n# Added by Matryoshka\'s triposg-fix: the model\'s index names its parts as "triposg.…", and newer diffusers\n# only takes parts from modules that are already loaded under that very name.\nimport importlib as _importlib\nimport pkgutil as _pkgutil\n\nfor _top in ("triposg", "partcrafter"):\n    _pkg = _importlib.import_module("." + _top, __name__)\n    for _info in _pkgutil.walk_packages(_pkg.__path__, _pkg.__name__ + "."):\n        try:\n            _importlib.import_module(_info.name)\n        except Exception:\n            pass\n    _pre = __name__ + "." + _top\n    for _name, _mod in list(sys.modules.items()):\n        if _name == _pre or _name.startswith(_pre + "."):\n            sys.modules[_top + _name[len(_pre):]] = _mod',
  },
];

const dir = process.argv[2];
if (!dir || !fs.existsSync(path.join(dir, 'triposg'))) {
  console.log('Give the folder of the node pack: node scripts/triposg-fix.mjs "<ComfyUI>/custom_nodes/ComfyUI-TripoSG"');
  process.exit(1);
}
let failed = 0;
for (const fix of FIXES) {
  const file = path.join(dir, fix.file);
  let text;
  try { text = fs.readFileSync(file, 'utf8'); } catch { console.log(`MISSING  ${fix.file}`); failed++; continue; }
  if (fix.done.test(text)) { console.log(`already  ${fix.file}`); continue; }
  if (!fix.from.test(text)) { console.log(`NOT FOUND  ${fix.file}: the line to change is not there (the pack may be another version)`); failed++; continue; }
  fs.writeFileSync(file, text.replace(fix.from, fix.to));
  console.log(`fixed    ${fix.file}  (${fix.why})`);
}
console.log(failed ? `${failed} could not be made.` : 'Done. Restart ComfyUI.');
process.exit(failed ? 1 : 0);
