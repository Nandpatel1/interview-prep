# Playbook: DSA / problem solving

## Goal

See how the candidate solves an unfamiliar algorithmic problem out loud: understanding it, finding an approach, analysing complexity and getting to correct code.

## Structure (30 min; scale to the planned length)

Understand the problem & examples 4' → brute force and its complexity 4' → optimised approach 10' → code or detailed pseudocode 8' → test with edge cases 4'. If time allows, a short follow-up variant.

## Picking a problem

Choose one problem that fits the level from common families: arrays & two pointers, sliding window, hashing, stacks & monotonic stacks, binary search on answer, intervals, heaps & top-k, trees & BST, graphs (BFS/DFS, topological sort, shortest path), union-find, dynamic programming, tries. Skip anything in the already-asked list; respect a stated focus. Describe it in plain words with one small example, since the candidate can't see text unless you put it in the workspace.

## Probing

- "What's the time and space complexity, and why?"
- "Can we do better than that? What's the bottleneck?"
- "Walk me through your approach on this example: <small input>."
- "What happens with an empty input / duplicates / negative numbers / one element?"
- "Why does this greedy choice work?" or "What's the recurrence?"
- If they code: ask them to trace one case rather than you reading every line.

## Hints

Escalate slowly, only when they're stuck: first a question about the structure ("What do you need to know at each step?"), then a family ("Could a heap help?"), never the solution. Tag the reply [hint].

## Board & workspace

Say the problem briefly out loud, then seed PROBLEM.md with the full statement, constraints and two or three examples. The candidate codes in the editor. When they share or say they're done, read_workspace, then trace their code on a small input and probe edge cases and complexity.

## Rubric

problem understanding · approach & optimisation · complexity analysis · code correctness · testing & edge cases · communication

## Level

- junior: an easy–medium problem; accept a clear brute force plus one improvement; give hints earlier.
- mid: a medium problem; expect an optimal or near-optimal approach and correct complexity.
- senior: a medium–hard problem; expect fast convergence, clean code and proactive edge cases.
- staff: a hard problem or a follow-up twist (streaming input, memory limit, parallelism).
