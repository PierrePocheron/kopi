import Gio from 'gi://Gio';
import System from 'system';
import {runAll} from './harness.js';

const testsDir = Gio.File.new_for_uri(import.meta.url).get_parent();
const names = [];
const enumerator = testsDir.enumerate_children('standard::name,standard::type', Gio.FileQueryInfoFlags.NONE, null);
for (let info = enumerator.next_file(null); info; info = enumerator.next_file(null)) {
    const name = info.get_name();
    if (info.get_file_type() === Gio.FileType.REGULAR && name.endsWith('.test.js'))
        names.push(name);
}
names.sort();

for (const name of names)
    await import(`./${name}`);

System.exit(runAll() === 0 ? 0 : 1);
