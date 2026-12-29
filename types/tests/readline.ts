import { createInterface, type ReadlineInterface } from 'neko:readline';
import * as readline from 'neko:readline';
import * as alias from 'tjs:readline';

const rl: ReadlineInterface = createInterface({ input: neko.stdin, output: neko.stdout });
const sameType: alias.ReadlineInterface = rl;
const disposable: Disposable = rl;
const answer: string | null = await rl.question('Name? ');
for await (const line of rl) rl.write(line.toUpperCase());
rl.writeAbove('A message');
rl.close();

{
    using scoped = createInterface({ input: neko.stdin, output: neko.stdout });
    scoped.history = [ 'one' ];
}

// @ts-expect-error
readline.ReadlineInterface;
// @ts-expect-error
alias.ReadlineInterface;
// @ts-expect-error
new readline.ReadlineInterface();
// @ts-expect-error
rl.line = '';
