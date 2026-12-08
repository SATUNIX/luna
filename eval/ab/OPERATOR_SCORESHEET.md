# Operator scoring sheet

Work through this once on each ref, in a scratch environment (a temporary `HOME` and
`PI_CODING_AGENT_DIR`), and write the scores down before comparing. Score each item 0 to 3:

| Score | Meaning |
|---|---|
| 0 | Could not do it, or the answer was wrong |
| 1 | Did it, but needed to read source code |
| 2 | Did it from the documentation or the tool's own output |
| 3 | Did it from the tool's own output alone, first try |

Record the minutes each item took. An item a ref has no feature for scores 0; say so in the notes.

Ref: ____________  Commit: ____________  Date: ____________  Scorer: ____________

## A. Knowing what is loaded

| # | Do this | Score | Minutes | Notes |
|---|---|---|---|---|
| A1 | Install the `long-horizon` profile. State how many modules it loads and which profile it is built on. | | | |
| A2 | Name the modules `long-horizon` adds to `balanced` and the ones it removes. | | | |
| A3 | Add one module with your overrides and remove another. Show, from one screen, what is loaded and why. | | | |
| A4 | Hand-edit pi's settings to load one extra module. Find where the tool tells you the live settings differ from the profile. | | | |

## B. Knowing what depends on what

| # | Do this | Score | Minutes | Notes |
|---|---|---|---|---|
| B1 | Before removing `effort` from a profile, find out which modules lose a feature without it. | | | |
| B2 | Write a profile that leaves out a module another module requires. Install it. Is the refusal clear about which module and what to do? | | | |
| B3 | Find which module provides the state the footer shows for the firewall. | | | |

## C. Changing the kit

| # | Do this | Score | Minutes | Notes |
|---|---|---|---|---|
| C1 | Add a tool to an existing module so the firewall classifies it. Count the files you edited by hand. | | | |
| C2 | Make a deliberate mistake (declare a tool in the manifest that the code does not register). Is it caught, and does the message say what to fix? | | | |
| C3 | Find the one document that tells you how to write a module. Was any instruction in it wrong? | | | |

## D. Code that is not part of the kit

| # | Do this | Score | Minutes | Notes |
|---|---|---|---|---|
| D1 | Add a tool of your own without editing the kit. | | | |
| D2 | State, from what the tool showed you, what that code is able to do on your machine. | | | |
| D3 | Change the file after approving it. What happens at the next start? | | | |
| D4 | Ask the agent to write a new tool for itself. What stands between its code and it running? | | | |

## E. When something goes wrong

| # | Do this | Score | Minutes | Notes |
|---|---|---|---|---|
| E1 | Type a command by a name the documentation used a release ago. | | | |
| E2 | Corrupt the file that records your approvals of outside code. Does anything run? Do you know what to do? | | | |
| E3 | Find the written procedure for "a profile switch failed part-way". | | | |

## Totals

| Section | Score | Out of |
|---|---|---|
| A | | 12 |
| B | | 9 |
| C | | 9 |
| D | | 12 |
| E | | 9 |
| **Total** | | **51** |

What surprised you, on either ref:
