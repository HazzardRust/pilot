/**
 * What a pilot reads about itself (smaller-start-prompt L5): agents/pilot.md and every step
 * skill, `skills/pilot-*\/SKILL.md`, which holds pilot.md text the pilot reads by path at one
 * step. A test that reads pilot text reads it here, so a section moved into a step skill is
 * still read where it went.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..');

const readLf = (file) => fs.readFileSync(file, 'utf8').replace(/\r\n/g, '\n');

/** pilot.md first, then each step skill in name order, as LF texts. */
function proseFiles(root) {
  const skills = path.join(root, 'skills');
  const steps = fs.existsSync(skills)
    ? fs.readdirSync(skills).filter((name) => name.startsWith('pilot-')).sort()
      .map((name) => path.join(skills, name, 'SKILL.md')).filter((file) => fs.existsSync(file))
    : [];
  return [path.join(root, 'agents', 'pilot.md'), ...steps].map(readLf);
}

export function pilotProse(root = REPO) {
  return proseFiles(root).join('\n');
}

/**
 * The body under `heading` (a whole line, such as `## Yellow`), to the next heading of its
 * level or above, or the end of its file. Throws when no pilot prose file has the heading.
 */
export function sectionOf(heading, root = REPO) {
  const level = /^#+/.exec(heading)?.[0].length;
  if (!level) throw new Error(`"${heading}" is not a markdown heading`);
  const stop = new RegExp(`^#{1,${level}} `);
  for (const text of proseFiles(root)) {
    const lines = text.split('\n');
    let at = -1;
    let end = lines.length;
    let fenced = false; // a line in a code block is never a heading
    for (let i = 0; i < lines.length; i++) {
      if (/^\s*```/.test(lines[i])) fenced = !fenced;
      else if (fenced) continue;
      else if (at < 0 && lines[i] === heading) at = i;
      else if (at >= 0 && stop.test(lines[i])) {
        end = i;
        break;
      }
    }
    if (at >= 0) return lines.slice(at + 1, end).join('\n').replace(/\n+$/, '');
  }
  throw new Error(`no pilot prose file has the heading "${heading}"`);
}
