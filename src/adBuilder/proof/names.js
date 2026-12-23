// A name for a piece nobody has saved: the app's own kind, but the same one every time for a seed, so a
// preview and its file agree.
import FileName from '../../components/FileNameGenerator';
import { makeRng } from '../../render/prng';

export const plainName = title =>
  String(title)
    .replace(/-[0-9a-f]{1,4}$/i, '')
    .replace(/([a-z])([A-Z])/g, '$1 $2');
export const nameFor = seed => plainName(FileName(makeRng(`${seed}-name`)));
