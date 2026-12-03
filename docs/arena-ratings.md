# Arena rating methodology

- Each model starts at 1000. Two-model battles use a K-factor of 32. In a three-model battle, the winner is compared with each completed loser using the same pre-battle ratings and K-factor of 16 per pair.
- A battle accepts one vote after all selected responses settle and at least two complete. The recorded vote saves the eligible model IDs. Failed responses and copied turns are excluded from ratings. The migration reconstructs historical participant lists from completed responses available at upgrade time.
- Global standings include guest votes. Just me uses the voter’s account, including a guest vote once its battle is claimed. Personal performance metrics come from the account’s own original battles.
- Models earn a numbered rank after 20 valid voted battles. The confidence label reflects sample count. Low is under 20, medium is 20–99, and high is 100 or more.
- Head-to-head records count direct outcomes where both models were eligible and one of them won. The recent record uses the last 20 such outcomes.
- Time to first token measures from the first provider attempt to the first text chunk, including any credential failover. Speed divides reported output tokens by the time between the first and last text chunks. Throughput is absent for a single chunk. Metric averages use the count of actual measurements for each field.
