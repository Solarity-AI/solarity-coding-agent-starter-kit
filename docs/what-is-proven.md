# What is proven

Each claim about this kit, with its proof. `node --test test/guards.test.mjs` runs the tests on a fresh clone: 5 tests, 12 guard answers, no network.

| Claim | Proof | State |
| --- | --- | --- |
| The kit holds 11 skills, 4 guard hooks and 3 agents | the folders [`skills/`](https://github.com/Solarity-AI/solarity-coding-agent-starter-kit/tree/main/skills) (11) and [`agents/`](https://github.com/Solarity-AI/solarity-coding-agent-starter-kit/tree/main/agents) (3), and the test `hooks.json wires all 4 guards through kit-run.js` | proven |
| `no-ai-credit` stops a git or gh write that carries an AI credit line | test `no-ai-credit: allowed, blocked, and malformed inputs` | proven |
| `wait-guard` stops a long wait in the foreground | test `wait-guard: allowed, blocked, and malformed inputs` | proven |
| `powershell-npm` stops plain `npm` in the PowerShell tool | test `powershell-npm: allowed, blocked, and malformed inputs` | proven |
| `agent-model` runs a read-only agent call with no model on Sonnet | test `agent-model: allowed, enforced read-only override, and malformed inputs` | proven |
| A guard that receives broken input does not stop your work | the malformed input in the same 4 tests | proven |
| The agents run on the models in the README table and have no edit tool | the `model:` and `tools:` lines in `agents/checker.md`, `agents/fast-reader.md` and `agents/test-runner.md` | proven |
| Claude Code accepts the plugin | `claude plugin validate .` ends with "Validation passed" | proven |

## Not proven yet

| Claim | What is missing | State |
| --- | --- | --- |
| The agents never change a file | They have no edit tool and are told not to change files, but they can run shell commands; no test watches them | not proven |
| The skills draw a correct picture of your project | A skill is a set of instructions for Claude; no test scores its answers | not proven |
| The guards save time or tokens | No measurement compares work with and without them | not proven |
| The guards catch every form of a blocked command | The tests cover 1 allowed and 1 blocked form for most guards, not each possible spelling | not proven |
