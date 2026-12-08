# todo

Registers a 'todo' tool for the LLM to manage a persistent TODO.md file (list, add, start, done, toggle, remove, clear) with an in-progress state; every action returns the whole list. Also registers /todos.

<!-- generated:interface -->
## Interface

Generated from `extension.json` by `npm run catalog`; edit the manifest, not this table. The buses are
described in `docs/system/icd/`.

| | |
|---|---|
| Status | stable |
| Category | workflow |
| Tools | `todo` (task_state) |
| Commands | `/todos` |
| Hooks | none |
| Provides | none |
| Consumes | none |
| Protection | none |
| Environment | `PI_KIT_TODO_FILE` |
| Tests | `tests/todo-session-smoke.ts` |
<!-- /generated:interface -->
