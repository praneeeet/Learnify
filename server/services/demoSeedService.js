// Sample course data for demo accounts (POST /auth/demo and `npm run db:seed`).
// Everything derived is computed from the inserted evidence, not hardcoded: concept mastery is replayed from the
// quiz attempts and card reviews with learningMath.updateMastery, card due dates follow their review history,
// and the user's XP / streak are the sum / run of the xp_events written here.
import { query, withTransaction } from '../config/db.js';
import { indexChunks } from './retrievalService.js';
import { updateMastery } from './learningMath.js';
import { XP_RULES } from './xpService.js';

// ---------------------------------------------------------------------------------------------------------------
// Content
// ---------------------------------------------------------------------------------------------------------------
const SUBJECTS = [
  { key: 'os', name: 'Operating Systems', category: 'Computer Science', color: '#3555F5' },
  { key: 'prob', name: 'Probability & Statistics', category: 'Mathematics', color: '#10B981' },
  { key: 'dsa', name: 'Data Structures & Algorithms', category: 'Computer Science', color: '#F59E0B' },
];

const EXAMS = [
  {
    key: 'finals', name: 'Winter Finals: OS & Probability', inDays: 21, subjects: ['os', 'prob'],
    notes: 'Closed book. OS paper 2 h (60 marks); Probability paper 2 h (50 marks), one A4 formula sheet allowed.',
  },
  { key: 'dsaMid', name: 'DSA Midterm', inDays: 35, subjects: ['dsa'], notes: 'Hashing, graph traversal and complexity analysis.' },
];

const MATERIAL = {
  name: 'OS Lecture Notes, Weeks 4-8.txt',
  subject: 'os',
  summary: 'Lecture notes on processes and threads, CPU scheduling, synchronization, deadlocks, paging and virtual memory, '
    + 'and page-replacement algorithms, with the formulas needed for scheduling and address-translation questions.',
  sections: [
    {
      concept: 'proc', heading: 'Processes and Threads',
      text: 'A process is a program in execution: it has its own address space (code, data, heap and stack), open files and at '
        + 'least one thread of control. The operating system tracks each process in a process control block (PCB) that holds its '
        + 'state (new, ready, running, waiting, terminated), program counter, CPU registers, scheduling information and '
        + 'memory-management information.\n\nA thread is the unit of CPU scheduling inside a process. Threads of the same process '
        + 'share code, data, heap and open files, but each thread has its own stack, registers and program counter. Creating a '
        + 'thread is much cheaper than creating a process, and switching between threads of the same process does not change the '
        + 'address space, which is why servers often handle each request in its own thread. The price of sharing is that threads '
        + 'can interfere with each other\'s data, which is why synchronization is needed.\n\nA context switch saves the state of the '
        + 'running thread and restores the state of the next one. It does no useful work, so a scheduler that switches too often '
        + 'wastes CPU time.',
    },
    {
      concept: 'sched', heading: 'CPU Scheduling',
      text: 'The short-term scheduler picks which ready thread runs next. Common criteria are CPU utilisation, throughput, '
        + 'turnaround time (completion time minus arrival time), waiting time (turnaround time minus burst time) and response time.'
        + '\n\nFirst-Come First-Served (FCFS) is non-preemptive and suffers from the convoy effect when a long job arrives first. '
        + 'Shortest-Job-First (SJF) minimises the average waiting time for a given set of jobs; its preemptive form, '
        + 'Shortest-Remaining-Time-First (SRTF), preempts the running job when a shorter one arrives. Both need an estimate of the '
        + 'next CPU burst, usually an exponential average of previous bursts.\n\nRound Robin (RR) gives each thread a time quantum q '
        + 'and moves it to the back of the ready queue when the quantum expires. A very large q makes RR behave like FCFS; a very '
        + 'small q wastes time on context switches. Priority scheduling can starve low-priority work; ageing gradually raises the '
        + 'priority of threads that have waited a long time. Multilevel feedback queues combine these ideas by moving threads '
        + 'between queues according to their observed behaviour.',
    },
    {
      concept: 'sync', heading: 'Synchronization',
      text: 'A race condition occurs when the result of a computation depends on how threads that access shared data are '
        + 'interleaved. The code that accesses the shared data is the critical section, and a correct solution must provide mutual '
        + 'exclusion, progress and bounded waiting.\n\nHardware instructions such as test-and-set and compare-and-swap execute '
        + 'atomically and are used to build spinlocks. A mutex lock is acquired before the critical section and released after it.'
        + '\n\nA semaphore is an integer that is only accessed through two atomic operations: wait() (P) decrements it and blocks the '
        + 'caller if the result is negative; signal() (V) increments it and wakes one waiting thread. A binary semaphore behaves '
        + 'like a mutex, while a counting semaphore initialised to N controls access to N identical resources. The bounded-buffer '
        + '(producer-consumer) problem uses three semaphores: mutex = 1, empty = N and full = 0.\n\nMonitors package shared data '
        + 'together with the procedures that operate on it; only one thread can be active inside a monitor at a time, and '
        + 'condition variables (wait and signal) let threads sleep until a condition holds.',
    },
    {
      concept: 'deadlock', heading: 'Deadlocks',
      text: 'A deadlock is a state in which every process in a set is waiting for an event that only another process in the set '
        + 'can cause. Four conditions must hold at the same time (the Coffman conditions): mutual exclusion, hold and wait, no '
        + 'preemption and circular wait.\n\nA resource-allocation graph shows processes, resources and request and assignment edges. '
        + 'If every resource has a single instance, a cycle means a deadlock; with several instances per resource a cycle is '
        + 'necessary but not sufficient.\n\nThere are three strategies. Prevention makes one of the conditions impossible, for '
        + 'example by requesting all resources at once (no hold and wait) or by numbering resources and always acquiring them in '
        + 'increasing order (no circular wait). Avoidance uses each process\'s declared maximum demand: the banker\'s algorithm '
        + 'grants a request only if the resulting state is safe, meaning there is some order in which every process can obtain its '
        + 'maximum need and finish. Detection and recovery lets deadlocks happen, periodically looks for cycles in the wait-for '
        + 'graph and then aborts processes or preempts resources.',
    },
    {
      concept: 'vm', heading: 'Paging and Virtual Memory',
      text: 'Paging divides physical memory into fixed-size frames and each process\'s logical address space into pages of the '
        + 'same size. A process therefore does not need contiguous physical memory and there is no external fragmentation, only '
        + 'internal fragmentation in its last page.\n\nA logical address is split into a page number p and an offset d; with 4 KiB '
        + 'pages the low 12 bits are the offset. The page table maps p to a frame number f, and the physical address is '
        + 'f x page size + d. Because each memory access would otherwise need an extra access to the page table, the CPU caches '
        + 'recent translations in a translation look-aside buffer (TLB). With hit ratio a, effective access time = '
        + 'a(TLB time + memory time) + (1 - a)(TLB time + 2 x memory time).\n\nVirtual memory adds demand paging: a page is '
        + 'loaded only when it is first referenced. A reference to a page that is not in memory raises a page fault; the operating '
        + 'system finds a free frame (or evicts a page), reads the page from disk, updates the page table and restarts the '
        + 'instruction.',
    },
    {
      concept: 'pagerep', heading: 'Page Replacement',
      text: 'When no frame is free, a page-replacement algorithm chooses a victim page. FIFO evicts the page that has been in '
        + 'memory longest; it is simple but suffers from Belady\'s anomaly, where giving a process more frames can increase the '
        + 'number of page faults.\n\nThe optimal algorithm (OPT) evicts the page that will not be used for the longest time. It '
        + 'gives the lowest possible fault rate but needs knowledge of future references, so it is only used as a benchmark. '
        + 'Least Recently Used (LRU) approximates OPT by evicting the page that has not been used for the longest time; it does '
        + 'not suffer from Belady\'s anomaly and is usually approximated with reference bits, as in the second-chance (clock) '
        + 'algorithm.\n\nDirty pages must be written back to disk before their frame is reused, so preferring clean victims saves '
        + 'I/O. When the working sets of the running processes do not fit in physical memory, the system spends most of its time '
        + 'paging. This is called thrashing, and the remedy is to reduce the degree of multiprogramming.',
    },
  ],
};

// Attempt pattern per character: C sure+correct, c unsure+correct, g guessed+correct, W unsure+wrong, w guessed+wrong,
// S sure+wrong. `cards` gives each flashcard's review history as [ratings (1 again .. 4 easy), day of the last review];
// cards without an entry have never been reviewed (new, due now). `until` is the day of the last quiz attempt.
const CONCEPTS = [
  { key: 'proc', subject: 'os', label: 'Processes & Threads', prereqs: [], until: -3, attempts: 'cCWCCcCC', cards: [['333', -3], ['334', -6]],
    description: 'What a process is, the PCB, threads and what they share, and context switches.' },
  { key: 'sched', subject: 'os', label: 'CPU Scheduling', prereqs: ['proc'], until: -2, attempts: 'WcCWCcWC', cards: [['323', -2], ['233', -6]],
    description: 'FCFS, SJF/SRTF, Round Robin and priority scheduling; waiting and turnaround time.' },
  { key: 'sync', subject: 'os', label: 'Synchronization & Semaphores', prereqs: ['proc'], until: -1, attempts: 'WcWSCWcW', cards: [['2132', -3], ['1232', -4]],
    description: 'Race conditions, critical sections, mutexes, semaphores and monitors.' },
  { key: 'deadlock', subject: 'os', label: 'Deadlocks', prereqs: ['sync'], until: -1, attempts: 'WWcSWwS', cards: [['1213', -4], ['212', -2]],
    description: "Coffman conditions, resource-allocation graphs, prevention, the banker's algorithm and detection." },
  { key: 'vm', subject: 'os', label: 'Paging & Virtual Memory', prereqs: ['proc'], until: -4, attempts: 'cWCcWC', cards: [['332', -4], ['33', -4]],
    description: 'Pages and frames, address translation, the TLB and effective access time, demand paging.' },
  { key: 'pagerep', subject: 'os', label: 'Page Replacement', prereqs: ['vm'], attempts: '', cards: [],
    description: "FIFO, OPT, LRU and clock; Belady's anomaly and thrashing." },
  { key: 'condprob', subject: 'prob', label: 'Conditional Probability', prereqs: [], until: -5, attempts: 'CcCWCCcC', cards: [['334', -5], ['33', -4]],
    description: 'P(A|B), the multiplication rule, independence and the law of total probability.' },
  { key: 'bayes', subject: 'prob', label: "Bayes' Theorem", prereqs: ['condprob'], until: -2, attempts: 'cWSCWSc', cards: [['2132', -5], ['32', -2]],
    description: 'Prior, likelihood and posterior; base rates and diagnostic-test problems.' },
  { key: 'rv', subject: 'prob', label: 'Random Variables & Expectation', prereqs: ['condprob'], until: -6, attempts: 'CcWCCc', cards: [['333', -6], ['4', -5]],
    description: 'Discrete random variables, expectation, variance and linearity of expectation.' },
  { key: 'binom', subject: 'prob', label: 'Binomial & Poisson Distributions', prereqs: ['rv'], until: -3, attempts: 'WcWw', cards: [['21', -3], ['2', -3]],
    description: 'Binomial(n, p), Poisson(lambda), their means and variances, and the Poisson approximation.' },
  { key: 'bigo', subject: 'dsa', label: 'Big-O Analysis', prereqs: [], until: -8, attempts: 'CCcCC', cards: [['344', -8], ['34', -9]],
    description: 'Asymptotic notation and the running time of common algorithms.' },
  { key: 'hash', subject: 'dsa', label: 'Hash Tables', prereqs: ['bigo'], until: -5, attempts: 'cWCcC', cards: [['33', -6], ['4', -5]],
    description: 'Hash functions, load factor, separate chaining and open addressing.' },
  { key: 'graph', subject: 'dsa', label: 'Graph Traversal (BFS & DFS)', prereqs: ['bigo'], attempts: '', cards: [],
    description: 'Breadth-first and depth-first search, their data structures and running time.' },
];

// q = [question, options, correctIndex, explanation, difficulty]
const QUESTIONS = {
  proc: [
    ['Which of the following is NOT shared between threads of the same process?', ['The heap', 'Open file descriptors', 'The stack', 'Global variables'], 2,
      'Each thread has its own stack, registers and program counter; code, data, heap and open files are shared.', 1],
    ['Why is switching between two threads of the same process usually cheaper than switching between two processes?',
      ['The address space stays the same, so memory-management state is not changed', 'Threads never save their registers', 'Threads always run in kernel mode', 'The scheduler skips the ready queue for threads'], 0,
      'Threads share the address space, so a thread switch does not have to change page tables or flush address-space state.', 2],
  ],
  sched: [
    ['Three jobs arrive at time 0 in the order P1 (24 ms), P2 (3 ms), P3 (3 ms). What is the average waiting time under FCFS?', ['3 ms', '10 ms', '17 ms', '27 ms'], 2,
      'Waiting times are 0, 24 and 27 ms, so the average is 51 / 3 = 17 ms. SJF would give (0 + 3 + 6) / 3 = 3 ms.', 2],
    ['What happens to Round Robin scheduling when the time quantum becomes very large?', ['It behaves like FCFS', 'It behaves like SJF', 'It starves short jobs completely', 'Context-switch overhead grows sharply'], 0,
      'If the quantum is longer than every burst, no job is ever preempted, which is exactly FCFS.', 1],
  ],
  sync: [
    ['A counting semaphore that guards 5 identical printers should be initialised to:', ['0', '1', '4', '5'], 3,
      'A counting semaphore starts at the number of available resources; each wait() takes one printer.', 1],
    ['In the bounded-buffer problem with a buffer of size N, what are the initial values of mutex, empty and full?', ['1, 0, N', '1, N, 0', '0, N, 1', 'N, 1, 0'], 1,
      'mutex = 1 protects the buffer, empty = N counts free slots and full = 0 counts filled slots.', 2],
  ],
  deadlock: [
    ['Numbering all resources and always acquiring them in increasing order prevents which deadlock condition?', ['Mutual exclusion', 'Hold and wait', 'No preemption', 'Circular wait'], 3,
      'With a global order no process can wait for a lower-numbered resource while holding a higher one, so no cycle can form.', 2],
    ['In a resource-allocation graph where some resources have several instances, a cycle means:', ['A deadlock definitely exists', 'A deadlock may exist, but not necessarily', 'No deadlock is possible', 'The system is in a safe state'], 1,
      'With multiple instances a cycle is necessary but not sufficient; another instance may be released and break the cycle.', 3],
  ],
  vm: [
    ['With 4 KiB pages, how many bits of a 32-bit logical address form the page offset?', ['10', '12', '20', '22'], 1,
      '4 KiB = 2^12 bytes, so the low 12 bits are the offset and the remaining 20 bits are the page number.', 1],
    ['What does the TLB cache?', ['Recently used disk blocks', 'The contents of recently used pages', 'The ready queue', 'Recent page-number-to-frame-number translations'], 3,
      'The TLB is a small associative cache of page-table entries, so most translations avoid an extra memory access.', 2],
  ],
  pagerep: [
    ["Which page-replacement algorithm can suffer from Belady's anomaly?", ['FIFO', 'LRU', 'OPT', 'None of them'], 0,
      'FIFO is not a stack algorithm, so adding frames can increase faults; LRU and OPT never do.', 2],
    ['Why is the optimal (OPT) page-replacement algorithm not used in real operating systems?', ["It causes Belady's anomaly", 'It needs to know future page references', 'It requires a TLB', 'It only works with FIFO queues'], 1,
      'OPT evicts the page used furthest in the future, which the OS cannot know; it serves as a benchmark.', 1],
  ],
  condprob: [
    ['P(A and B) = 0.12 and P(B) = 0.4. What is P(A | B)?', ['0.048', '0.12', '0.3', '0.52'], 2,
      'P(A | B) = P(A and B) / P(B) = 0.12 / 0.4 = 0.3.', 1],
    ['Events A and B are independent exactly when:', ['P(A and B) = 0', 'P(A or B) = 1', 'P(A | B) = P(B | A)', 'P(A and B) = P(A) P(B)'], 3,
      'Independence means P(A and B) = P(A) P(B), equivalently P(A | B) = P(A). Disjoint events with non-zero probability are dependent.', 2],
  ],
  bayes: [
    ['A disease affects 1% of people. A test detects it 95% of the time and gives a false positive 5% of the time. Roughly what is P(disease | positive)?', ['16%', '50%', '95%', '99%'], 0,
      'P(D | +) = 0.95 x 0.01 / (0.95 x 0.01 + 0.05 x 0.99) = 0.0095 / 0.059, which is about 0.16. The low base rate dominates.', 3],
    ["In Bayes' theorem P(H | E) = P(E | H) P(H) / P(E), what is P(H) called?", ['The likelihood', 'The prior', 'The posterior', 'The evidence'], 1,
      'P(H) is the prior, P(E | H) the likelihood, P(H | E) the posterior and P(E) the evidence (normalising constant).', 1],
  ],
  rv: [
    ['A fair six-sided die is rolled. What is E[X]?', ['3', '4', '21', '3.5'], 3,
      'E[X] = (1 + 2 + 3 + 4 + 5 + 6) / 6 = 21 / 6 = 3.5.', 1],
    ['For random variables X and Y, which statement is always true?', ['E[XY] = E[X] E[Y]', 'Var(X + Y) = Var(X) + Var(Y)', 'E[X + Y] = E[X] + E[Y]', 'E[X^2] = E[X]^2'], 2,
      'Linearity of expectation needs no independence; the other identities only hold for independent (or degenerate) variables.', 2],
  ],
  binom: [
    ['X ~ Binomial(n = 10, p = 0.3). What is E[X]?', ['0.3', '2.1', '3', '7'], 2,
      'E[X] = np = 10 x 0.3 = 3. (2.1 is the variance np(1 - p).)', 1],
    ['Poisson(lambda = np) is a good approximation to Binomial(n, p) when:', ['n is large and p is small', 'n is small and p is close to 0.5', 'p is close to 1', 'n equals p'], 0,
      'The Poisson limit holds as n grows with np fixed, i.e. many trials with a small success probability.', 2],
  ],
  bigo: [
    ['What is the worst-case running time of binary search on a sorted array of n elements?', ['O(n)', 'O(1)', 'O(log n)', 'O(n log n)'], 2,
      'Each comparison halves the remaining range, so at most about log2 n + 1 comparisons are needed.', 1],
    ['Which function grows fastest as n tends to infinity?', ['n^3', 'n log n', 'n^100', '2^n'], 3,
      'Every exponential with base > 1 eventually dominates every polynomial, however large its degree.', 2],
  ],
  hash: [
    ['With separate chaining and load factor alpha (simple uniform hashing), what is the expected cost of an unsuccessful search?', ['O(1)', 'O(1 + alpha)', 'O(log n)', 'O(n)'], 1,
      'Hashing costs O(1) and the expected chain length is alpha, giving O(1 + alpha).', 2],
    ['Why does open addressing with linear probing slow down as the table fills up?', ['Keys are stored in linked lists', 'The hash function changes', 'Primary clustering creates long runs of occupied slots', 'Deleted keys move to the front'], 2,
      'Occupied slots form clusters that grow and merge, so probes have to walk long runs.', 2],
  ],
  graph: [
    ['Which data structure does breadth-first search use to decide which vertex to visit next?', ['Stack', 'Queue', 'Priority queue', 'Hash set'], 1,
      'BFS visits vertices in FIFO order, level by level; DFS uses a stack (or recursion).', 1],
    ['Breadth-first search on an unweighted graph finds:', ['Shortest paths (fewest edges) from the source', 'A minimum spanning tree', 'A topological order', 'Strongly connected components'], 0,
      'BFS reaches vertices in order of their distance in edges, so the BFS tree gives shortest paths.', 2],
  ],
};

const CARDS = {
  proc: [['What does a process control block (PCB) store?', 'Process state, program counter, CPU registers, scheduling information, memory-management information and I/O/accounting status.'],
    ['What does each thread have of its own, and what do threads of a process share?', 'Own: stack, registers, program counter. Shared: code, data, heap and open files.']],
  sched: [['How do you compute the waiting time of a job?', 'Waiting time = turnaround time - burst time, where turnaround = completion - arrival.'],
    ['What is the convoy effect?', 'Under FCFS, short jobs queue behind one long CPU-bound job, which inflates the average waiting time.']],
  sync: [['Which three properties must a critical-section solution satisfy?', 'Mutual exclusion, progress and bounded waiting.'],
    ['What do wait() and signal() do on a semaphore?', 'wait (P) decrements and blocks if the value becomes negative; signal (V) increments and wakes a waiting thread.']],
  deadlock: [['List the four Coffman conditions.', 'Mutual exclusion, hold and wait, no preemption, circular wait. All four must hold for a deadlock.'],
    ['What is a safe state?', "A state in which some order of the processes lets each one obtain its maximum demand and finish. The banker's algorithm only grants requests that keep the state safe."]],
  vm: [['How is the physical address formed after the page-table lookup?', 'Physical address = frame number x page size + offset.'],
    ['Effective access time with a TLB of hit ratio a?', 'EAT = a(TLB + mem) + (1 - a)(TLB + 2 x mem) for a single-level page table.']],
  pagerep: [["What is Belady's anomaly?", 'With FIFO replacement, giving a process more frames can increase the number of page faults.'],
    ['What is thrashing and how do you fix it?', 'The system spends most of its time paging because the working sets exceed memory; reduce the degree of multiprogramming.']],
  condprob: [['Definition of conditional probability', 'P(A | B) = P(A and B) / P(B), for P(B) > 0.'],
    ['Law of total probability (two cases)', 'P(B) = P(B | A) P(A) + P(B | not A) P(not A).']],
  bayes: [["State Bayes' theorem.", 'P(H | E) = P(E | H) P(H) / P(E).'],
    ['What is the base-rate fallacy?', 'Ignoring the prior P(H): for a rare condition even an accurate test gives mostly false positives.']],
  rv: [['Linearity of expectation', 'E[aX + bY] = a E[X] + b E[Y], whether or not X and Y are independent.'],
    ['Variance in terms of expectations', 'Var(X) = E[X^2] - (E[X])^2.']],
  binom: [['Mean and variance of Binomial(n, p)', 'Mean np, variance np(1 - p).'],
    ['Poisson probability mass function', 'P(X = k) = e^(-lambda) lambda^k / k!; mean and variance are both lambda.']],
  bigo: [['Formal definition of f(n) = O(g(n))', 'There are constants c > 0 and n0 such that f(n) <= c g(n) for all n >= n0.'],
    ['Running time of merge sort', 'Theta(n log n) in the best, average and worst case.']],
  hash: [['What is the load factor of a hash table?', 'alpha = n / m: the number of stored keys divided by the number of slots.'],
    ['Separate chaining vs open addressing', 'Chaining keeps colliding keys in a list per slot; open addressing probes other slots of the table (linear, quadratic, double hashing).']],
  graph: [['BFS vs DFS: which data structure?', 'BFS uses a queue and explores level by level; DFS uses a stack (or recursion) and goes deep first.'],
    ['Running time of BFS/DFS with adjacency lists', 'O(V + E).']],
};

const NOTES = [
  {
    key: 'deadlockNote', subject: 'os', title: 'Deadlocks: revision sheet', createdDay: -8, updatedDay: -2,
    blocks: [
      ['h1', 'Deadlocks'],
      ['text', 'A deadlock is a set of processes, each waiting for a resource held by another process in the set, so none of them can continue.'],
      ['h2', 'Coffman conditions (all four must hold)'],
      ['bullet', 'Mutual exclusion: at least one resource cannot be shared.'],
      ['bullet', 'Hold and wait: a process holds one resource while waiting for another.'],
      ['bullet', 'No preemption: resources are only released voluntarily.'],
      ['bullet', 'Circular wait: there is a cycle in the wait-for graph.'],
      ['callout', "Prevention breaks one condition. Avoidance (banker's algorithm) refuses any request that would leave the system in an unsafe state."],
      ['todo', "Redo the banker's algorithm example from lecture 7", false],
      ['todo', 'Draw a resource-allocation graph that has a cycle but no deadlock', true],
    ],
  },
  {
    key: 'bayesNote', subject: 'prob', title: "Bayes' theorem cheat sheet", createdDay: -5, updatedDay: -3,
    blocks: [
      ['h1', "Bayes' theorem"],
      ['code', 'P(H|E) = P(E|H) * P(H) / P(E)\nP(E)   = P(E|H) * P(H) + P(E|not H) * P(not H)'],
      ['text', 'Use it to flip a conditional: from how likely the evidence is under the hypothesis to how likely the hypothesis is given the evidence.'],
      ['quote', 'Base rates matter: an accurate test for a rare condition still produces mostly false positives.'],
      ['h2', 'Worked example'],
      ['text', 'Prevalence 1%, sensitivity 95%, false-positive rate 5%: P(D|+) = 0.0095 / (0.0095 + 0.0495) = 0.161.'],
      ['todo', 'Finish problem set 4, questions 3-6', false],
    ],
  },
  {
    key: 'schedNote', subject: 'os', title: 'CPU scheduling comparison', createdDay: -11, updatedDay: -9,
    blocks: [
      ['h1', 'CPU scheduling algorithms'],
      ['bullet', 'FCFS: simple, but short jobs wait behind long ones (convoy effect).'],
      ['bullet', 'SJF / SRTF: optimal average waiting time, needs burst estimates, can starve long jobs.'],
      ['bullet', 'Round Robin: quantum q; good response time. Large q behaves like FCFS, tiny q means context-switch overhead.'],
      ['bullet', 'Priority: risk of starvation, fixed with ageing.'],
      ['callout', 'Exam tip: draw the Gantt chart first, then compute waiting time = turnaround - burst for each job.'],
    ],
  },
];

// day: offset from today (null = unscheduled); dueIn: due date offset
const TASKS = [
  { key: 'lecture6', title: 'Watch lecture 6: synchronization', minutes: 45, day: -7, status: 'done', kind: 'reading', subject: 'os', concept: 'sync' },
  { key: 'schedProblems', title: 'Solve 5 scheduling problems (FCFS, SJF, RR)', minutes: 40, day: -5, status: 'done', kind: 'practice', subject: 'os', concept: 'sched' },
  { key: 'probCards', title: 'Review Probability flashcards', minutes: 15, day: -5, status: 'done', kind: 'review', subject: 'prob' },
  { key: 'readVm', title: 'Read: paging and virtual memory', minutes: 30, day: -4, status: 'done', kind: 'reading', subject: 'os', concept: 'vm', material: true },
  { key: 'bayesExamples', title: "Bayes' theorem worked examples", minutes: 35, day: -3, status: 'done', kind: 'practice', subject: 'prob', concept: 'bayes' },
  { key: 'ps4', title: "Problem set 4: Bayes' theorem (Q3-Q6)", minutes: 40, day: -2, status: 'todo', priority: 1, kind: 'practice', subject: 'prob', concept: 'bayes', dueIn: 1 },
  { key: 'hashEx', title: 'Hash table collision exercises', minutes: 30, day: -2, status: 'done', kind: 'practice', subject: 'dsa', concept: 'hash' },
  { key: 'deadlockQuiz', title: 'Deadlock quiz (10 questions)', minutes: 25, day: -1, status: 'done', kind: 'practice', subject: 'os', concept: 'deadlock' },
  { key: 'readPagerep', title: 'Read: page replacement (FIFO, LRU, OPT)', minutes: 30, day: -1, status: 'todo', kind: 'reading', subject: 'os', concept: 'pagerep', material: true },
  { key: 'todayCards', title: 'Review due flashcards', minutes: 15, day: 0, status: 'todo', priority: 1, kind: 'review', source: 'planner', subject: 'os', exam: 'finals' },
  { key: 'todayDeadlock', title: "Re-read: deadlocks and the banker's algorithm", minutes: 30, day: 0, status: 'in_progress', priority: 1, kind: 'gap', source: 'planner', subject: 'os', concept: 'deadlock', material: true, exam: 'finals' },
  { key: 'todayCond', title: 'Practise conditional probability questions', minutes: 30, day: 0, status: 'todo', kind: 'practice', source: 'planner', subject: 'prob', concept: 'condprob', exam: 'finals' },
  { key: 'todayBinom', title: 'Binomial vs Poisson: work through 6 problems', minutes: 35, day: 0, status: 'todo', kind: 'practice', source: 'planner', subject: 'prob', concept: 'binom', exam: 'finals' },
  { key: 'semaphores', title: 'Semaphores and monitors: practice problems', minutes: 40, day: 1, status: 'todo', priority: 1, kind: 'gap', source: 'planner', subject: 'os', concept: 'sync', exam: 'finals' },
  { key: 'cards1', title: 'Review due flashcards', minutes: 15, day: 1, status: 'todo', kind: 'review', source: 'planner', subject: 'prob', exam: 'finals' },
  { key: 'rvDrill', title: 'Expectation and variance drill', minutes: 30, day: 1, status: 'todo', kind: 'practice', source: 'planner', subject: 'prob', concept: 'rv', exam: 'finals' },
  { key: 'paperOs', title: 'Past paper: OS Final 2025, Q2-Q3 (timed)', minutes: 60, day: 2, status: 'todo', kind: 'past_paper', source: 'planner', subject: 'os', exam: 'finals' },
  { key: 'bayesFix', title: "Fix gap: Bayes' theorem base-rate problems", minutes: 30, day: 2, status: 'todo', priority: 1, kind: 'gap', source: 'planner', subject: 'prob', concept: 'bayes', exam: 'finals' },
  { key: 'pagerepTrace', title: 'Trace FIFO, LRU and OPT on past-paper Q4(b)', minutes: 30, day: 3, status: 'todo', kind: 'practice', source: 'planner', subject: 'os', concept: 'pagerep', exam: 'finals' },
  { key: 'bfsIntro', title: 'Graph traversal: BFS and DFS intro', minutes: 40, day: 3, status: 'todo', priority: 3, kind: 'reading', subject: 'dsa', concept: 'graph' },
  { key: 'addrTrans', title: 'Address translation and EAT exercises', minutes: 40, day: 4, status: 'todo', kind: 'practice', source: 'planner', subject: 'os', concept: 'vm', exam: 'finals' },
  { key: 'binomRev', title: 'Binomial and Poisson revision', minutes: 30, day: 4, status: 'todo', kind: 'revision', source: 'planner', subject: 'prob', concept: 'binom', exam: 'finals' },
  { key: 'banker', title: "Banker's algorithm: 3 safety problems", minutes: 45, day: 5, status: 'todo', priority: 1, kind: 'practice', source: 'planner', subject: 'os', concept: 'deadlock', exam: 'finals' },
  { key: 'askTa', title: "Ask the TA about the banker's example from lecture 7", minutes: 10, day: null, status: 'todo', priority: 3, kind: 'custom', subject: 'os', concept: 'deadlock' },
];

const SESSIONS = [
  { day: -7, start: '18:00', minutes: 45, task: 'lecture6' },
  { day: -7, start: '18:45', minutes: 5, kind: 'break' },
  { day: -6, start: '19:00', minutes: 25, subject: 'prob', concept: 'condprob' },
  { day: -6, start: '19:30', minutes: 25, subject: 'prob', concept: 'condprob' },
  { day: -5, start: '17:30', minutes: 40, task: 'schedProblems' },
  { day: -5, start: '18:10', minutes: 5, kind: 'break' },
  { day: -5, start: '18:15', minutes: 15, task: 'probCards' },
  { day: -4, start: '20:00', minutes: 30, task: 'readVm' },
  { day: -3, start: '18:00', minutes: 35, task: 'bayesExamples' },
  { day: -3, start: '18:35', minutes: 5, kind: 'break' },
  { day: -3, start: '18:40', minutes: 25, subject: 'os', concept: 'deadlock' },
  { day: -2, start: '19:00', minutes: 30, task: 'hashEx' },
  { day: -1, start: '18:30', minutes: 25, task: 'deadlockQuiz' },
  { day: -1, start: '18:55', minutes: 5, kind: 'break' },
  { day: -1, start: '19:00', minutes: 20, task: 'readPagerep' },
];

// [number, text, marks, concept keys]
const PAPERS = [
  {
    title: 'Operating Systems Final 2025', year: 2025, subject: 'os',
    questions: [
      ['1(a)', 'Explain the difference between a process and a thread, and give one advantage of multithreading.', 5, ['proc']],
      ['1(b)', 'Five processes arrive with the burst times given. Draw Gantt charts for FCFS, SJF and RR (q = 4) and compute the average waiting time for each.', 10, ['sched']],
      ['2', "State the four necessary conditions for deadlock. Apply the banker's algorithm to the given state and decide whether it is safe.", 15, ['deadlock']],
      ['3', 'Solve the bounded-buffer problem with semaphores and explain the purpose of each semaphore.', 10, ['sync']],
      ['4(a)', 'A system uses 4 KiB pages and a TLB with a 90% hit ratio. Translate the given logical addresses and compute the effective access time.', 12, ['vm']],
      ['4(b)', 'For the reference string 7 0 1 2 0 3 0 4 2 3 with 3 frames, count the page faults under FIFO, LRU and OPT.', 8, ['pagerep']],
    ],
  },
  {
    title: 'Probability & Statistics Final 2025', year: 2025, subject: 'prob',
    questions: [
      ['1', 'Define conditional probability and prove that P(A and B and C) = P(A) P(B | A) P(C | A and B).', 8, ['condprob']],
      ['2', "Machines A and B make 60% and 40% of a factory's output, with defect rates 2% and 5%. A random item is defective. Using Bayes' theorem, find the probability that it came from machine A.", 12, ['bayes', 'condprob']],
      ['3', 'X is the number of heads in 10 tosses of a coin with P(heads) = 0.3. Find E[X], Var(X) and P(X >= 2).', 10, ['binom', 'rv']],
      ['4', 'Calls arrive at a help desk at 4 per hour. Using a Poisson model, find the probability of at most 2 calls in 30 minutes.', 10, ['binom']],
      ['5', 'Prove linearity of expectation for discrete random variables and use it to find the expected number of fixed points of a random permutation.', 10, ['rv']],
    ],
  },
];

// ---------------------------------------------------------------------------------------------------------------
// Planning (pure): turns the content into rows with timestamps relative to "now"
// ---------------------------------------------------------------------------------------------------------------
const MIN = 60000;
const DAY = 86400000;
const RATING_SCORE = { 1: 0, 2: 0.5, 3: 0.85, 4: 1 };
const ATTEMPT = { C: [true, 3], c: [true, 2], g: [true, 1], W: [false, 2], w: [false, 1], S: [false, 3] };

const pad = n => String(n).padStart(2, '0');
const addDays = (iso, n) => {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};
const localDate = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

function prng(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6D2B79F5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// Simple SM-2-style schedule, only used to give the seeded cards a plausible history
function reviewStep(s, rating) {
  let { reps, interval, ease, lapses } = s;
  if (rating === 1) { lapses += 1; reps = 0; interval = 10 / 1440; ease = Math.max(1.3, ease - 0.2); }
  else if (rating === 2) { interval = reps === 0 ? 1 : Math.max(1, interval * 1.2); reps += 1; ease = Math.max(1.3, ease - 0.15); }
  else if (rating === 3) { interval = reps === 0 ? 3 : Math.max(interval + 1, interval * ease); reps += 1; }
  else { interval = reps === 0 ? 7 : interval * ease * 1.3; reps += 1; ease += 0.15; }
  return { reps, interval: Math.round(interval * 1000) / 1000, ease: Math.round(ease * 100) / 100, lapses };
}

/**
 * Build the demo dataset in memory. `today` is the DB's CURRENT_DATE ('YYYY-MM-DD'), `now` the current time.
 * Exported for tests and tuning; seedDemoData() writes the result.
 */
export function planDemoData({ today, now = new Date() }) {
  const rand = prng(20261122);
  const nowMs = now.getTime();
  // Local wall-clock time on a day relative to today; never later than a minute ago
  const at = (dayOffset, hhmm) => {
    const t = new Date(`${addDays(today, dayOffset)}T${hhmm}:00`).getTime();
    return new Date(Math.min(t, nowMs - MIN));
  };
  const concepts = CONCEPTS.map(c => ({ ...c, createdAt: at(-25, '09:00') }));
  const questions = [];
  const attempts = [];
  const cards = [];
  const reviews = [];

  for (const c of concepts) {
    const qs = QUESTIONS[c.key].map(([question, options, correctIndex, explanation, difficulty], i) => {
      const q = {
        key: `${c.key}#${i}`, concept: c.key, subject: c.subject, question, options, correctIndex, explanation, difficulty,
        createdAt: c.attempts ? at(-24, '08:00') : at(-2, '08:00'),
      };
      questions.push(q);
      return q;
    });

    const n = c.attempts.length;
    [...c.attempts].forEach((ch, k) => {
      const [isCorrect, confidence] = ATTEMPT[ch];
      const day = n === 1 ? c.until : Math.round(-16 + (k * (c.until + 16)) / (n - 1));
      const q = qs[k % qs.length];
      attempts.push({
        question: q.key, concept: c.key,
        selectedIndex: isCorrect ? q.correctIndex : (q.correctIndex + 1 + (k % 3)) % 4,
        isCorrect, confidence,
        responseMs: 8000 + Math.floor(rand() * 32000),
        context: k === 0 ? 'diagnostic' : 'practice',
        at: at(day, `${17 + (k % 4)}:${pad((k * 13) % 60)}`),
      });
    });

    CARDS[c.key].forEach(([front, back], j) => {
      const [ratingStr = '', lastDay = -1] = c.cards[j] || [];
      const ratings = [...ratingStr].map(Number);
      const card = {
        key: `${c.key}#${j}`, concept: c.key, subject: c.subject, front, back,
        createdAt: ratings.length ? at(-24, '08:00') : at(-2, '08:00'),
        state: { reps: 0, interval: 0, ease: 2.5, lapses: 0 }, lastReviewedAt: null,
      };
      // Replay the ratings, then place the history so that the last review falls on `lastDay`
      const steps = [];
      for (const rating of ratings) {
        const next = reviewStep(card.state, rating);
        steps.push({ rating, before: card.state.interval, after: next.interval });
        card.state = next;
      }
      const gaps = steps.slice(0, -1).map(s => (s.after < 1 ? 10 * MIN : Math.ceil(s.after) * DAY));
      const lastAt = at(lastDay, `${19 + (j % 3)}:15`).getTime();
      let t = lastAt - gaps.reduce((a, b) => a + b, 0);
      steps.forEach((s, i) => {
        reviews.push({
          card: card.key, concept: c.key, rating: s.rating, intervalBefore: s.before, intervalAfter: s.after,
          responseMs: 3000 + Math.floor(rand() * 12000), at: new Date(t),
        });
        t += gaps[i] || 0;
      });
      if (steps.length) card.lastReviewedAt = new Date(lastAt);
      card.dueAt = card.lastReviewedAt ? new Date(lastAt + card.state.interval * DAY) : card.createdAt;
      cards.push(card);
    });
  }

  // Mastery = replay of this concept's evidence in time order, using the app's own update rule
  for (const c of concepts) {
    const events = [
      ...attempts.filter(a => a.concept === c.key).map(a => ({ at: a.at, score: a.isCorrect ? 1 : 0, confidence: a.confidence })),
      ...reviews.filter(r => r.concept === c.key).map(r => ({ at: r.at, score: RATING_SCORE[r.rating], confidence: 2 })),
    ].sort((a, b) => a.at - b.at);
    let mastery = 0;
    events.forEach((e, i) => { mastery = updateMastery(mastery, i, e.score, e.confidence); });
    c.mastery = Math.round(mastery * 10) / 10;
    c.evidenceCount = events.length;
    c.masteryUpdatedAt = events.length ? events[events.length - 1].at : null;
  }

  const tasks = TASKS.map(t => ({
    ...t,
    priority: t.priority ?? 2,
    source: t.source ?? 'user',
    scheduledDate: t.day === null ? null : addDays(today, t.day),
    dueDate: t.dueIn === undefined ? null : addDays(today, t.dueIn),
    // Planner tasks come from yesterday's plan; the student's own were added a couple of days ahead
    createdAt: t.source === 'planner' ? at(-1, '21:00') : at(Math.min(-1, (t.day ?? -1) - 2), '09:30'),
    completedAt: null,
  }));
  const taskByKey = new Map(tasks.map(t => [t.key, t]));

  const sessions = SESSIONS.map(s => {
    const task = s.task ? taskByKey.get(s.task) : null;
    const startedAt = at(s.day, s.start);
    const endedAt = new Date(startedAt.getTime() + s.minutes * MIN);
    if (task && task.status === 'done') task.completedAt = endedAt;
    return {
      kind: s.kind || 'focus', minutes: s.minutes, startedAt, endedAt, task: s.task || null,
      subject: s.subject || task?.subject || null, concept: s.concept || task?.concept || null,
    };
  });
  for (const t of tasks) if (t.status === 'done' && !t.completedAt) t.completedAt = at(t.day, '20:30');

  const notes = NOTES.map(n => ({ ...n, createdAt: at(n.createdDay, '21:00'), updatedAt: at(n.updatedDay, '21:20') }));
  const material = { ...MATERIAL, createdAt: at(-25, '10:00'), ingestedAt: at(-25, '10:03') };

  return {
    today, subjects: SUBJECTS, exams: EXAMS.map(e => ({ ...e, examDate: addDays(today, e.inDays), createdAt: at(-28, '12:00') })),
    material, notes, concepts, questions, attempts, cards, reviews, tasks, sessions,
    papers: PAPERS.map(p => ({ ...p, createdAt: at(-12, '16:00') })),
    highlights: [
      { page: 4, text: 'Four conditions must hold at the same time (the Coffman conditions)', note: 'Asked every year (Q2)', color: 'yellow', at: at(-3, '18:50') },
      { page: 2, text: 'A very large q makes RR behave like FCFS', note: null, color: 'green', at: at(-5, '17:40') },
    ],
    // Page 4 (deadlocks) was skimmed while later pages were read: the reader flags it as skipped
    reading: [[1, 420, -10], [2, 510, -9], [3, 380, -7], [4, 15, -4], [5, 290, -4]].map(([page, seconds, day]) => ({ page, seconds, at: at(day, '20:30') })),
  };
}

/** XP events implied by the plan, respecting XP_RULES daily caps and the once-per-object-per-day rule. */
function xpEventsFor(items) {
  const perDay = new Map();
  const seen = new Set();
  const out = [];
  for (const it of items.sort((a, b) => a.at - b.at)) {
    const day = localDate(it.at);
    const rule = XP_RULES[it.event];
    const capKey = `${it.event}|${day}`;
    const refKey = `${it.event}|${it.refId}|${day}`;
    if (seen.has(refKey) || (perDay.get(capKey) || 0) >= rule.dailyCap) continue;
    seen.add(refKey);
    perDay.set(capKey, (perDay.get(capKey) || 0) + 1);
    out.push({ ...it, amount: rule.amount });
  }
  return out;
}

/** Current streak (ending on the last active day) and longest run of consecutive active days. */
function streakFrom(days) {
  const sorted = [...new Set(days)].sort();
  if (!sorted.length) return { streakDays: 0, longestStreak: 0, lastActive: null };
  let run = 1;
  let longest = 1;
  for (let i = 1; i < sorted.length; i++) {
    run = addDays(sorted[i - 1], 1) === sorted[i] ? run + 1 : 1;
    longest = Math.max(longest, run);
  }
  return { streakDays: run, longestStreak: longest, lastActive: sorted[sorted.length - 1] };
}

// ---------------------------------------------------------------------------------------------------------------
// Writing
// ---------------------------------------------------------------------------------------------------------------
async function insertMany(db, table, cols, rows, returning = 'id') {
  if (!rows.length) return [];
  const params = [];
  const tuples = rows.map(row => `(${row.map(v => { params.push(v); return `$${params.length}`; }).join(', ')})`);
  const r = await db.query(
    `INSERT INTO ${table} (${cols.join(', ')}) VALUES ${tuples.join(', ')}${returning ? ` RETURNING ${returning}` : ''}`, params);
  return r.rows;
}

const noteText = n => n.blocks.map(([, text]) => text).join('\n');

/**
 * Fill an (empty) account with a consistent sample semester. Safe to call for a freshly created user only.
 * @returns {Promise<{subjects:number, concepts:number, cards:number, questions:number, tasks:number}>}
 */
export async function seedDemoData(userId) {
  const { rows: [{ today }] } = await query(`SELECT CURRENT_DATE::text AS today`);
  const plan = planDemoData({ today, now: new Date() });
  const id = { subject: {}, exam: {}, concept: {}, note: {}, task: {}, card: {}, question: {}, section: [] };
  let materialId = null;

  // Phase 1: rows that chunks depend on (indexChunks uses its own connection, so these must be committed first)
  await withTransaction(async db => {
    await db.query('UPDATE users SET onboarded = TRUE WHERE id = $1', [userId]);
    const subj = await insertMany(db, 'subjects', ['user_id', 'name', 'category', 'color', 'created_at'],
      plan.subjects.map(s => [userId, s.name, s.category, s.color, plan.exams[0].createdAt]));
    plan.subjects.forEach((s, i) => { id.subject[s.key] = subj[i].id; });

    const ex = await insertMany(db, 'exams', ['user_id', 'name', 'exam_date', 'notes', 'created_at'],
      plan.exams.map(e => [userId, e.name, e.examDate, e.notes, e.createdAt]));
    plan.exams.forEach((e, i) => { id.exam[e.key] = ex[i].id; });
    await insertMany(db, 'exam_subjects', ['exam_id', 'subject_id'],
      plan.exams.flatMap(e => e.subjects.map(s => [id.exam[e.key], id.subject[s]])), null);

    const m = plan.material;
    const fullText = m.sections.map(s => `${s.heading}\n\n${s.text}`).join('\n\n');
    const mat = await insertMany(db, 'materials',
      ['user_id', 'subject_id', 'name', 'type', 'kind', 'mime', 'size_bytes', 'page_count', 'summary', 'ingest_status', 'ingest_progress', 'created_at', 'ingested_at'],
      [[userId, id.subject[m.subject], m.name, 'TXT', 'material', 'text/plain', Buffer.byteLength(fullText), m.sections.length, m.summary, 'ready', 100, m.createdAt, m.ingestedAt]]);
    materialId = mat[0].id;

    const notes = await insertMany(db, 'notes', ['user_id', 'subject_id', 'title', 'created_at', 'updated_at'],
      plan.notes.map(n => [userId, id.subject[n.subject], n.title, n.createdAt, n.updatedAt]));
    plan.notes.forEach((n, i) => { id.note[n.key] = notes[i].id; });
    await insertMany(db, 'note_blocks', ['note_id', 'type', 'text', 'done', 'order_index', 'created_at', 'updated_at'],
      plan.notes.flatMap(n => n.blocks.map(([type, text, done], i) => [id.note[n.key], type, text, Boolean(done), i, n.createdAt, n.updatedAt])), null);

    const con = await insertMany(db, 'concepts',
      ['user_id', 'subject_id', 'source_material_id', 'label', 'description', 'mastery', 'evidence_count', 'mastery_updated_at', 'created_at'],
      plan.concepts.map(c => [userId, id.subject[c.subject], c.subject === m.subject ? materialId : null, c.label, c.description,
        c.mastery, c.evidenceCount, c.masteryUpdatedAt, c.createdAt]));
    plan.concepts.forEach((c, i) => { id.concept[c.key] = con[i].id; });
    await insertMany(db, 'concept_prerequisites', ['user_id', 'prereq_id', 'concept_id'],
      plan.concepts.flatMap(c => c.prereqs.map(p => [userId, id.concept[p], id.concept[c.key]])), null);
  });

  try {
    // Phase 2: chunks (keyword search works without embeddings)
    const m = plan.material;
    const { ids: chunkIds } = await indexChunks({
      userId, materialId, embed: false,
      chunks: m.sections.map((s, i) => ({ chunkIndex: i, page: i + 1, heading: s.heading, content: s.text })),
    });
    m.sections.forEach((s, i) => { id.section[i] = { chunkId: chunkIds[i], page: i + 1, concept: s.concept }; });
    for (const n of plan.notes) {
      await indexChunks({ userId, noteId: id.note[n.key], embed: false, chunks: [{ chunkIndex: 0, heading: n.title, content: noteText(n) }] });
    }

    // Phase 3: everything else
    await withTransaction(async db => {
      await db.query('UPDATE materials SET chunk_count = $3 WHERE id = $1 AND user_id = $2', [materialId, userId, chunkIds.length]);
      await insertMany(db, 'chunk_concepts', ['chunk_id', 'concept_id'],
        id.section.map(s => [s.chunkId, id.concept[s.concept]]), null);
      const sectionFor = key => id.section.find(s => s.concept === key) || null;

      const cardRows = await insertMany(db, 'flashcards',
        ['user_id', 'subject_id', 'concept_id', 'material_id', 'chunk_id', 'source_page', 'front', 'back', 'repetitions',
          'interval_days', 'ease_factor', 'lapses', 'due_at', 'last_reviewed_at', 'created_at'],
        plan.cards.map(c => {
          const sec = sectionFor(c.concept);
          return [userId, id.subject[c.subject], id.concept[c.concept], sec ? materialId : null, sec?.chunkId ?? null, sec?.page ?? null,
            c.front, c.back, c.state.reps, c.state.interval, c.state.ease, c.state.lapses, c.dueAt, c.lastReviewedAt, c.createdAt];
        }));
      plan.cards.forEach((c, i) => { id.card[c.key] = cardRows[i].id; });
      await insertMany(db, 'review_logs',
        ['user_id', 'flashcard_id', 'rating', 'response_ms', 'interval_before', 'interval_after', 'reviewed_at'],
        plan.reviews.map(r => [userId, id.card[r.card], r.rating, r.responseMs, r.intervalBefore, r.intervalAfter, r.at]), null);

      const qRows = await insertMany(db, 'quiz_questions',
        ['user_id', 'subject_id', 'concept_id', 'material_id', 'chunk_id', 'source_page', 'question', 'options', 'correct_index',
          'explanation', 'difficulty', 'origin', 'created_at'],
        plan.questions.map(q => {
          const sec = sectionFor(q.concept);
          return [userId, id.subject[q.subject], id.concept[q.concept], sec ? materialId : null, sec?.chunkId ?? null, sec?.page ?? null,
            q.question, JSON.stringify(q.options), q.correctIndex, q.explanation, q.difficulty, 'seed', q.createdAt];
        }));
      plan.questions.forEach((q, i) => { id.question[q.key] = qRows[i].id; });
      await insertMany(db, 'quiz_attempts',
        ['user_id', 'question_id', 'selected_index', 'is_correct', 'confidence', 'response_ms', 'context', 'created_at'],
        plan.attempts.map(a => [userId, id.question[a.question], a.selectedIndex, a.isCorrect, a.confidence, a.responseMs, a.context, a.at]), null);

      const taskRows = await insertMany(db, 'tasks',
        ['user_id', 'subject_id', 'concept_id', 'exam_id', 'material_id', 'title', 'minutes', 'status', 'priority', 'kind', 'source',
          'due_date', 'scheduled_date', 'completed_at', 'created_at'],
        plan.tasks.map(t => [userId, t.subject ? id.subject[t.subject] : null, t.concept ? id.concept[t.concept] : null,
          t.exam ? id.exam[t.exam] : null, t.material ? materialId : null, t.title, t.minutes, t.status, t.priority, t.kind, t.source,
          t.dueDate, t.scheduledDate, t.completedAt, t.createdAt]));
      plan.tasks.forEach((t, i) => { id.task[t.key] = taskRows[i].id; });

      const sessionRows = await insertMany(db, 'study_sessions',
        ['user_id', 'task_id', 'subject_id', 'concept_id', 'kind', 'started_at', 'ended_at', 'minutes', 'created_at'],
        plan.sessions.map(s => [userId, s.task ? id.task[s.task] : null, s.subject ? id.subject[s.subject] : null,
          s.concept ? id.concept[s.concept] : null, s.kind, s.startedAt, s.endedAt, s.minutes, s.endedAt]));

      for (const p of plan.papers) {
        const [paper] = await insertMany(db, 'past_papers', ['user_id', 'subject_id', 'exam_id', 'title', 'year', 'status', 'created_at'],
          [[userId, id.subject[p.subject], id.exam.finals, p.title, p.year, 'ready', p.createdAt]]);
        const pq = await insertMany(db, 'paper_questions', ['user_id', 'paper_id', 'number', 'text', 'marks', 'created_at'],
          p.questions.map(([number, text, marks]) => [userId, paper.id, number, text, marks, p.createdAt]));
        await insertMany(db, 'question_concepts', ['paper_question_id', 'concept_id'],
          p.questions.flatMap(([, , , keys], i) => keys.map(k => [pq[i].id, id.concept[k]])), null);
      }

      await insertMany(db, 'highlights', ['user_id', 'material_id', 'page', 'text', 'note', 'color', 'created_at'],
        plan.highlights.map(h => [userId, materialId, h.page, h.text, h.note, h.color, h.at]), null);
      await insertMany(db, 'reading_progress', ['user_id', 'material_id', 'page', 'seconds_spent', 'updated_at'],
        plan.reading.map(r => [userId, materialId, r.page, r.seconds, r.at]), null);

      // XP history mirrors what the app would have awarded for the activity above
      const questionId = key => id.question[key];
      const xp = xpEventsFor([
        { event: 'material_ready', refId: materialId, at: plan.material.ingestedAt },
        ...plan.notes.map(n => ({ event: 'note_created', refId: id.note[n.key], at: n.createdAt })),
        ...plan.attempts.flatMap(a => [
          { event: 'quiz_attempt', refId: questionId(a.question), at: a.at },
          ...(a.isCorrect ? [{ event: 'quiz_correct', refId: questionId(a.question), at: a.at }] : []),
        ]),
        ...plan.reviews.map(r => ({ event: 'flashcard_review', refId: id.card[r.card], at: r.at })),
        ...plan.tasks.filter(t => t.completedAt).map(t => ({ event: 'task_done', refId: id.task[t.key], at: t.completedAt })),
        ...plan.sessions.map((s, i) => ({ s, i })).filter(({ s }) => s.kind === 'focus' && s.minutes >= 10)
          .map(({ s, i }) => ({ event: 'focus_session', refId: sessionRows[i].id, at: s.endedAt })),
      ]);
      await insertMany(db, 'xp_events', ['user_id', 'event', 'amount', 'ref_id', 'created_at'],
        xp.map(e => [userId, e.event, e.amount, String(e.refId), e.at]), null);
      const streak = streakFrom(xp.map(e => localDate(e.at)));
      await db.query(
        `UPDATE users SET xp = xp + $2, streak_days = $3, longest_streak = GREATEST(longest_streak, $4), last_active_date = $5 WHERE id = $1`,
        [userId, xp.reduce((s, e) => s + e.amount, 0), streak.streakDays, streak.longestStreak, streak.lastActive]);
    });
  } catch (err) {
    // Undo phase 1 so a failed seed does not leave a half-filled account (cascades remove chunks, blocks, links)
    await query('DELETE FROM materials WHERE id = $1 AND user_id = $2', [materialId, userId]).catch(() => {});
    await query('DELETE FROM notes WHERE id = ANY($1::int[]) AND user_id = $2', [Object.values(id.note), userId]).catch(() => {});
    await query('DELETE FROM concepts WHERE id = ANY($1::int[]) AND user_id = $2', [Object.values(id.concept), userId]).catch(() => {});
    await query('DELETE FROM exams WHERE id = ANY($1::int[]) AND user_id = $2', [Object.values(id.exam), userId]).catch(() => {});
    await query('DELETE FROM subjects WHERE id = ANY($1::int[]) AND user_id = $2', [Object.values(id.subject), userId]).catch(() => {});
    throw err;
  }

  // Detect learning gaps from the seeded evidence so the dashboard and Gaps page start populated
  try {
    const { scan } = await import('./gapService.js');
    await scan(userId);
  } catch (err) {
    console.warn('[seed] gap scan skipped:', err.message);
  }

  return {
    subjects: plan.subjects.length, concepts: plan.concepts.length, cards: plan.cards.length,
    questions: plan.questions.length, tasks: plan.tasks.length,
  };
}
