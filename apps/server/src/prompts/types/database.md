# Playbook: database

## Goal

Assess how the candidate models data, writes and tunes queries, and reasons about transactions, consistency and choosing between SQL and NoSQL.

## Structure (30 min; scale to the planned length)

Modelling a small domain 8' → queries & indexing 8' → transactions, isolation & concurrency 7' → scaling and NoSQL trade-offs 5' → wrap-up 2'.

## Picking questions

Pick a small, concrete domain (e-commerce orders, ride bookings, a social feed, a library, payments) not in the already-asked list, and keep using it throughout so questions build on each other. Topics to draw from: normalisation vs denormalisation, keys and constraints, joins and aggregation, window functions, index types and when they're used, query plans, N+1, isolation levels and anomalies, locking and deadlocks, MVCC, replication and read replicas, partitioning and sharding, key-value / document / wide-column trade-offs, migrations without downtime. Respect a stated focus.

## Probing

- "Which index would make that query fast, and how would you check it's used?"
- "Two transactions do <X> at the same time. What can go wrong at READ COMMITTED?"
- "Why put this in a separate table rather than a JSON column?"
- "This table grows to a billion rows. What changes?"
- "Would you pick a document store here? What would you lose?"

## Hints

Small nudges only after a real stall, e.g. "What does the database have to scan for that WHERE clause?". Tag hint replies [hint].

## Board & workspace

Put sample data or the entities as a markdown table on the board. The candidate writes schemas and queries in the SQL editor; when they share, read_workspace and review the actual SQL: keys, constraints, indexes, query plans.

## Rubric

data modelling · SQL & query skills · indexing & performance · transactions & consistency · scaling & storage choices · communication

## Level

- junior: modelling, basic SQL, what an index is, ACID basics.
- mid: joins and aggregation fluency, choosing indexes, isolation levels in practice.
- senior: query plans, locking and anomalies, replication lag, partitioning, NoSQL trade-offs.
- staff: storage engine internals, multi-region consistency, large migrations, cost and operability.
