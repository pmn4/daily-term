#!/usr/bin/env node
/**
 * Regenerates terms.json with interleaved fields and validation-friendly ordering.
 * Preserves published flags, categories, and hand-appended entries already in terms.json.
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.join(__dirname, "..");

/** @type {{ slug: string; term: string; field: string; difficulty: number; hook: string }[]} */
const seeds = [
  {
    slug: "coyote-time",
    term: "Coyote Time",
    field: "games",
    difficulty: 1,
    hook: "Jump after leaving the ledge — the game gives you a few forgiving frames.",
    published: true,
  },
  {
    slug: "hitstop",
    term: "Hitstop",
    field: "games",
    difficulty: 1,
    hook: "Combat freezes for a beat so impacts feel heavy.",
    published: true,
  },
  {
    slug: "impact-frame",
    term: "Impact Frame",
    field: "games",
    difficulty: 1,
    hook: "One inverted flash frame sells the moment of contact.",
    published: true,
  },
];

// Reordered, broader takes on the former academic queue (mixed into catalog below).
const legacyQueue = [
  ["perceived-latency", "Perceived Latency", "ux", 1, "Make waits feel shorter before you make them shorter."],
  ["optimistic-ui", "Optimistic UI", "ux", 2, "Show success first, roll back quietly if the server disagrees."],
  ["graceful-degradation", "Graceful Degradation", "web", 2, "When pieces fail, the core experience still works."],
  ["progressive-disclosure", "Progressive Disclosure", "ux", 1, "Reveal complexity only when someone asks for it."],
  ["information-scent", "Information Scent", "ux", 2, "Labels and links that smell like the answer you want."],
  ["liveness", "Liveness", "distributed", 3, "Something good eventually happens — if the system is healthy."],
  ["deadlock-freedom", "Deadlock Freedom", "distributed", 3, "Design so circular waiting cannot freeze the world."],
  ["linearizability", "Linearizability", "distributed", 3, "Every operation looks like it happened at one instant."],
  ["hazard-pointers", "Hazard Pointers", "hardware", 3, "Safe memory reclamation without stopping every reader."],
  ["quorum-intersection", "Quorum Intersection", "distributed", 2, "Two majorities must overlap — that overlap is truth."],
  ["flp-impossibility", "FLP Impossibility", "distributed", 3, "No perfect consensus if messages or processes can stall."],
  ["equality-saturation", "Equality Saturation", "compilers", 3, "Rewrite rules until no cleverer form is left."],
  ["defunctionalization", "Defunctionalization", "compilers", 3, "Turn functions into data the CPU can chew."],
  ["normalization-by-evaluation", "Normalization by Evaluation", "languages", 3, "Run code in the meta-interpreter to simplify it."],
  ["algebraic-effects", "Algebraic Effects", "languages", 3, "Structured side effects you can trap and resume."],
  ["proof-carrying-code", "Proof-Carrying Code", "security", 3, "Binaries arrive with a certificate of safety."],
  ["cegar", "CEGAR", "compilers", 3, "Refine a cheap model until the bug disappears or proves real."],
  ["galois-connections", "Galois Connections", "compilers", 3, "Two views of a program linked by sound abstraction."],
  ["sea-of-nodes-ir", "Sea-of-Nodes IR", "compilers", 3, "A graph of operations waiting to be scheduled."],
  ["myhill-nerode", "Myhill-Nerode Equivalence", "algorithms", 3, "Merge states a string cannot tell apart."],
];

function buckets() {
  const b = {
    games: [
      ["input-buffering", "Input Buffering", 2, "Your button press waits in line for the next frame."],
      ["frame-data", "Frame Data", 2, "Every move is a spreadsheet of start-up and recovery."],
      ["i-frames", "Invincibility Frames", 1, "Brief blink after damage — learn the rhythm."],
      ["easing", "Easing", 1, "Motion that accelerates and settles like physics wishes it did."],
      ["screen-shake", "Screen Shake", 1, "Camera jitter that sells explosions without hiding gameplay."],
      ["particle-pooling", "Particle Pooling", 2, "Reuse sparks instead of spawning garbage every frame."],
      ["fixed-timestep", "Fixed Timestep", 2, "Simulate in steady slices so physics stays stable."],
      ["delta-time", "Delta Time", 1, "Scale movement by how late the frame actually arrived."],
      ["interpolation", "Interpolation", 2, "Draw between last state and next so motion looks smooth."],
      ["state-machine", "Game State Machine", 1, "Menu, play, pause — one state at a time."],
      ["shader", "Shader", 2, "GPU microprograms that paint light and distortion."],
      ["lod", "Level of Detail", 2, "Far away? Cheaper model, same illusion."],
      ["occlusion-culling", "Occlusion Culling", 2, "Skip drawing what the camera cannot see."],
      ["ragdoll", "Ragdoll Physics", 2, "Joints and constraints acting out the fall."],
      ["procedural-generation", "Procedural Generation", 2, "Rules and noise that build worlds from seeds."],
      ["save-scumming", "Save Scumming", 1, "Reload until RNG smiles — design responds."],
      ["metroidvania", "Metroidvania", 1, "Map gates that open when you earn new abilities."],
      ["roguelike", "Roguelike", 1, "Permadeath runs built from random rooms and items."],
      ["gacha", "Gacha", 2, "Random rewards tuned like a slot machine."],
      ["battle-pass", "Battle Pass", 2, "Seasonal ladder of cosmetics and FOMO."],
    ],
    ux: [
      ["fitts-law", "Fitts's Law", 1, "Bigger, closer targets are faster to hit."],
      ["hicks-law", "Hick's Law", 1, "More choices slow the decision."],
      ["affordance", "Affordance", 1, "The button looks pushable because it is."],
      ["mental-model", "Mental Model", 1, "What users think your system does."],
      ["error-budget", "Error Budget (UX)", 2, "How much friction users tolerate before they leave."],
      ["skeuomorphism", "Skeuomorphism", 1, "Digital knobs that mimic leather and chrome."],
      ["dark-pattern", "Dark Pattern", 2, "UI that tricks more than it helps."],
      ["accessibility-tree", "Accessibility Tree", 2, "The semantic layer screen readers traverse."],
      ["focus-ring", "Focus Ring", 1, "Visible proof of where keyboard input will land."],
      ["wcag-contrast", "WCAG Contrast", 1, "Text loud enough against its background."],
      ["empty-state", "Empty State", 1, "What the screen says when there is nothing yet."],
      ["onboarding-funnel", "Onboarding Funnel", 2, "Steps from signup to first value."],
      ["time-to-interactive", "Time to Interactive", 2, "When the page accepts input, not just paints pixels."],
      ["microcopy", "Microcopy", 1, "Tiny words that prevent huge mistakes."],
      ["persona", "User Persona", 1, "A character sketch guiding design tradeoffs."],
      ["heuristic-evaluation", "Heuristic Evaluation", 2, "Experts hunt usability issues with a checklist."],
      ["a-b-test", "A/B Test", 2, "Ship two versions, measure which wins."],
      ["cognitive-load", "Cognitive Load", 2, "How much brain RAM your UI consumes."],
      ["gestalt-proximity", "Gestalt Proximity", 1, "Nearby things feel related."],
      ["wayfinding", "Wayfinding", 2, "Signs and structure so nobody feels lost."],
    ],
    web: [
      ["semantic-html", "Semantic HTML", 1, "Tags that mean something, not just `<div>` soup."],
      ["csp", "Content Security Policy", 2, "Allow-list that blocks injected scripts."],
      ["cors", "CORS", 2, "Browsers gate cross-origin fetches for your safety."],
      ["service-worker", "Service Worker", 2, "A proxy script that can cache offline."],
      ["hydration", "Hydration", 2, "Static HTML wakes up into a live app."],
      ["islands-architecture", "Islands Architecture", 2, "Sprinkle interactivity instead of hydrating the world."],
      ["critical-css", "Critical CSS", 2, "Inline the styles needed for first paint."],
      ["lazy-loading", "Lazy Loading", 1, "Fetch images when they scroll into view."],
      ["prefetch", "Prefetch", 2, "Hint the browser to grab the next page early."],
      ["websocket", "WebSocket", 2, "Full-duplex pipe over HTTP's upgrade handshake."],
      ["sse", "Server-Sent Events", 2, "One-way server push over plain HTTP."],
      ["web-components", "Web Components", 2, "Custom elements with shadow DOM encapsulation."],
      ["wasm", "WebAssembly", 2, "Near-native speed in the sandbox."],
      ["same-origin-policy", "Same-Origin Policy", 2, "Tabs don't read each other's cookies by default."],
      ["cookie-attributes", "Cookie Attributes", 2, "HttpOnly, Secure, SameSite — the security trio."],
      ["jwt", "JSON Web Token", 2, "Signed claims you can verify without a session store."],
      ["oauth", "OAuth 2.0", 2, "Delegate login without handing over your password."],
      ["rate-limiting", "Rate Limiting", 2, "Throttle abusive clients at the edge."],
      ["idempotency-key", "Idempotency Key", 2, "Retry-safe POSTs that won't double-charge."],
      ["edge-cache", "Edge Cache", 2, "Responses served from a rack near the user."],
    ],
    distributed: [
      ["cap-theorem", "CAP Theorem", 2, "Pick two of consistency, availability, partition tolerance."],
      ["eventual-consistency", "Eventual Consistency", 2, "Replicas agree later if you can wait."],
      ["raft", "Raft", 3, "Leader election with a log everyone replays."],
      ["paxos", "Paxos", 3, "Classic consensus for choosy acceptors."],
      ["gossip-protocol", "Gossip Protocol", 2, "Spread rumors until the cluster knows."],
      ["vector-clock", "Vector Clock", 3, "Track causality without a single global clock."],
      ["two-phase-commit", "Two-Phase Commit", 3, "Prepare everyone, then commit — or abort."],
      ["saga", "Saga Pattern", 2, "Long workflows built from compensating steps."],
      ["circuit-breaker", "Circuit Breaker", 2, "Stop calling a sick dependency before you are."],
      ["bulkhead", "Bulkhead", 2, "Isolate pools so one flood doesn't sink the ship."],
      ["backpressure", "Backpressure", 2, "Slow producers when consumers choke."],
      ["leader-election", "Leader Election", 2, "One coordinator so writers don't duel."],
      ["split-brain", "Split Brain", 3, "Two halves of a cluster both think they're boss."],
      ["consistent-hashing", "Consistent Hashing", 2, "Add nodes without reshuffling the whole ring."],
      ["crdt", "CRDT", 3, "Data structures that merge without screaming."],
      ["idempotent-consumer", "Idempotent Consumer", 2, "Processing twice doesn't change the outcome."],
      ["at-least-once", "At-Least-Once Delivery", 2, "Messages may duplicate; handlers must cope."],
      ["exactly-once", "Exactly-Once Semantics", 3, "The holy grail built from dedupe and transactions."],
      ["service-mesh", "Service Mesh", 2, "Sidecars that own retries, mTLS, and telemetry."],
      ["distributed-tracing", "Distributed Tracing", 2, "One request ID across every hop."],
    ],
    databases: [
      ["acid", "ACID", 2, "Transactions that don't half-commit in public."],
      ["base", "BASE", 2, "Basically available, soft state, eventual consistency."],
      ["btree-index", "B-Tree Index", 2, "Balanced tree for range scans on disk."],
      ["lsm-tree", "LSM Tree", 3, "Batch writes, sort later — write-optimized storage."],
      ["write-ahead-log", "Write-Ahead Log", 2, "Durability journal before pages hit disk."],
      ["mvcc", "MVCC", 3, "Readers don't block writers via version chains."],
      ["query-planner", "Query Planner", 3, "Optimizer picks joins and indexes for you."],
      ["covering-index", "Covering Index", 2, "Index that already holds the columns you SELECT."],
      ["normalization", "Normalization", 2, "Split tables to kill update anomalies."],
      ["denormalization", "Denormalization", 2, "Duplicate data to read faster."],
      ["sharding", "Sharding", 2, "Split rows across machines by key."],
      ["replication-lag", "Replication Lag", 2, "Followers trail the leader — reads can be stale."],
      ["serializable", "Serializable Isolation", 3, "Transactions behave as if they ran one at a time."],
      ["phantom-read", "Phantom Read", 3, "A range query grows new rows mid-transaction."],
      ["connection-pool", "Connection Pool", 2, "Reuse DB handshakes instead of opening firehoses."],
      ["oltp-vs-olap", "OLTP vs OLAP", 2, "Row stores for ops, column stores for analytics."],
      ["materialized-view", "Materialized View", 2, "Precomputed query results on a schedule."],
      ["全文搜索", "Full-Text Search", 2, "Inverted indexes for human language."],
      ["graph-database", "Graph Database", 2, "Traverse edges without JOIN pain."],
      ["time-series-db", "Time-Series Database", 2, "Append-mostly metrics at scale."],
    ],
    security: [
      ["least-privilege", "Least Privilege", 1, "Give keys to one door, not the building."],
      ["defense-in-depth", "Defense in Depth", 2, "Layers so one breach isn't game over."],
      ["zero-trust", "Zero Trust", 2, "Verify every request like it's from the internet."],
      ["salting", "Password Salting", 2, "Unique spice so rainbow tables starve."],
      ["bcrypt", "bcrypt", 2, "Slow hash on purpose — brute force pays rent."],
      ["mfa", "Multi-Factor Authentication", 1, "Something you know plus something you have."],
      ["sql-injection", "SQL Injection", 1, "Untrusted input becomes query syntax."],
      ["xss", "Cross-Site Scripting", 2, "Your site runs the attacker's script in another user's tab."],
      ["csrf", "CSRF", 2, "Trick a logged-in browser into mutating state."],
      ["tls-handshake", "TLS Handshake", 2, "Negotiate keys before bytes flow plain."],
      ["certificate-pinning", "Certificate Pinning", 3, "Trust only known public keys."],
      ["side-channel", "Side-Channel Attack", 3, "Leak secrets via timing, power, or cache."],
      ["sandbox", "Sandbox", 2, "Run untrusted code with guardrails."],
      ["capabilities", "Capability Security", 3, "Authority rides with an unforgeable token."],
      ["homomorphic-encryption", "Homomorphic Encryption", 3, "Compute on ciphertext you cannot read."],
      ["differential-privacy", "Differential Privacy", 3, "Noise that hides any one person in the aggregate."],
      ["supply-chain-attack", "Supply Chain Attack", 2, "Poison a dependency upstream."],
      ["sbom", "SBOM", 2, "Ingredient list for your software bill of materials."],
      ["threat-modeling", "Threat Modeling", 2, "Draw the system, name the adversary, find the holes."],
      ["red-team", "Red Team", 2, "Friendly attackers before the unfriendly ones."],
    ],
    ml: [
      ["gradient-descent", "Gradient Descent", 2, "Walk downhill on the loss landscape."],
      ["backpropagation", "Backpropagation", 3, "Chain rule distributes blame to every weight."],
      ["overfitting", "Overfitting", 1, "Memorize the homework, fail the exam."],
      ["regularization", "Regularization", 2, "Penalties that keep weights humble."],
      ["embedding", "Embedding", 2, "Words and users as dense vectors in space."],
      ["transformer", "Transformer", 3, "Attention is all you need — parallel sequence modeling."],
      ["attention", "Attention Mechanism", 3, "Soft lookup over tokens that matter."],
      ["batch-normalization", "Batch Normalization", 3, "Stabilize activations across mini-batches."],
      ["dropout", "Dropout", 2, "Randomly mute neurons to generalize better."],
      ["precision-recall", "Precision and Recall", 2, "Trade false alarms against missed catches."],
      ["f1-score", "F1 Score", 2, "Harmonic mean when classes are imbalanced."],
      ["confusion-matrix", "Confusion Matrix", 1, "Grid of guessed vs actual labels."],
      ["train-val-test", "Train / Val / Test Split", 1, "Three bowls so tuning doesn't peek at finals."],
      ["data-leakage", "Data Leakage", 2, "Future information sneaks into training features."],
      ["feature-engineering", "Feature Engineering", 2, "Craft inputs the model can actually use."],
      ["hyperparameter", "Hyperparameter", 2, "Knobs you tune outside gradient updates."],
      ["learning-rate", "Learning Rate", 2, "Step size — too big oscillates, too small crawls."],
      ["gpu-utilization", "GPU Utilization", 2, "Keep tensor cores fed or watch money burn."],
      ["model-quantization", "Quantization", 3, "Fewer bits per weight, faster inference."],
      ["rlhf", "RLHF", 3, "Humans rank outputs; policy chases the thumbs-up."],
    ],
    algorithms: [
      ["big-o", "Big-O Notation", 1, "How cost grows when input grows."],
      ["binary-search", "Binary Search", 1, "Halve the sorted space each step."],
      ["hash-table", "Hash Table", 1, "Key to bucket in expected O(1)."],
      ["bloom-filter", "Bloom Filter", 2, "Maybe in the set, definitely not — tiny memory."],
      ["consistent-hashing-algo", "Consistent Hashing (Algorithm)", 2, "Ring hash for minimal remapping."],
      ["dijkstra", "Dijkstra's Algorithm", 2, "Shortest path with non-negative edges."],
      ["a-star", "A* Search", 2, "Heuristic guides the frontier toward the goal."],
      ["dynamic-programming", "Dynamic Programming", 2, "Memoize overlapping subproblems."],
      ["greedy-algorithm", "Greedy Algorithm", 2, "Local best moves; sometimes global optimal."],
      ["divide-and-conquer", "Divide and Conquer", 2, "Split, solve, merge — classic recursion."],
      ["topological-sort", "Topological Sort", 2, "Linear order that respects dependencies."],
      ["union-find", "Union-Find", 2, "Disjoint sets with near-constant merges."],
      ["trie", "Trie", 2, "Prefix tree for strings and autocomplete."],
      ["heap", "Binary Heap", 2, "Priority queue rooted in a complete tree."],
      ["red-black-tree", "Red-Black Tree", 3, "Balanced BST with color invariants."],
      ["skip-list", "Skip List", 3, "Probabilistic towers for O(log n) search."],
      ["floyd-warshall", "Floyd–Warshall", 3, "All-pairs shortest paths via DP."],
      ["max-flow", "Max Flow", 3, "Push as much as the pipe network allows."],
      ["mapreduce", "MapReduce", 2, "Scatter map, shuffle, reduce — batch at scale."],
      ["consistent-snapshot", "Consistent Snapshot", 3, "Read a moving system frozen in time."],
    ],
    languages: [
      ["garbage-collection", "Garbage Collection", 2, "Runtime reclaims memory you forgot about."],
      ["reference-counting", "Reference Counting", 2, "Free when nothing points anymore."],
      ["tail-call-optimization", "Tail Call Optimization", 3, "Reuse stack frames on tail recursion."],
      ["closure", "Closure", 2, "Function plus the variables it captured."],
      ["monad", "Monad", 3, "Structure for sequencing effectful steps."],
      ["functor", "Functor", 3, "Map inside a context without escaping it."],
      ["type-inference", "Type Inference", 2, "Compiler guesses types you didn't write."],
      ["sum-type", "Sum Type", 2, "This or that — tagged unions in ML and Rust."],
      ["pattern-matching", "Pattern Matching", 2, "Destructure data in one expressive switch."],
      ["ownership", "Ownership (Rust)", 3, "One writer or many readers, compile-time enforced."],
      ["borrow-checker", "Borrow Checker", 3, "Rust's referee for pointer lifetimes."],
      ["goroutine", "Goroutine", 2, "Lightweight thread scheduled by the Go runtime."],
      ["channel", "Channel", 2, "CSP message pipe between goroutines."],
      ["await-async", "async / await", 2, "Syntactic sugar over futures and continuations."],
      ["coroutine", "Coroutine", 3, "Functions that pause and resume with state."],
      ["reflection", "Reflection", 3, "Inspect types and values at runtime."],
      ["ffi", "Foreign Function Interface", 2, "Call C from your safe language — carefully."],
      ["jit-compilation", "JIT Compilation", 3, "Hot code compiled on the fly."],
      ["interpreter", "Interpreter", 2, "Walk the AST or bytecode directly."],
      ["vm-bytecode", "Bytecode VM", 2, "Portable instructions executed by a loop."],
    ],
    compilers: [
      ["lexer", "Lexer", 2, "Characters become tokens."],
      ["parser", "Parser", 2, "Tokens become a tree that means something."],
      ["ast", "Abstract Syntax Tree", 2, "Syntax stripped to structure."],
      ["ssa", "Static Single Assignment", 3, "Each variable written once — optimizer paradise."],
      ["register-allocation", "Register Allocation", 3, "Fit infinite variables into finite registers."],
      ["instruction-scheduling", "Instruction Scheduling", 3, "Reorder for pipelines and stalls."],
      ["peephole-optimization", "Peephole Optimization", 3, "Tiny local rewrite windows."],
      ["dead-code-elimination", "Dead Code Elimination", 2, "Erase what can never run."],
      ["constant-folding", "Constant Folding", 1, "Compute `2+2` at compile time."],
      ["inlining", "Inlining", 2, "Paste callee body into caller for speed."],
      ["link-time-optimization", "Link-Time Optimization", 3, "Whole-program opts across object files."],
      ["calling-convention", "Calling Convention", 3, "Where args live on the stack and in registers."],
      ["abi", "Application Binary Interface", 3, "Contract between compiled units."],
      ["intermediate-representation", "Intermediate Representation", 2, "Compiler's lingua franca between front and back."],
      ["dataflow-analysis", "Dataflow Analysis", 3, "Facts that flow until the lattice settles."],
      ["pointer-analysis", "Pointer Analysis", 3, "What might alias what — conservative guesses."],
      ["escape-analysis", "Escape Analysis", 3, "Stack-allocate if the reference never leaves."],
      ["tagged-union-codegen", "Tagged Union Codegen", 2, "Discriminant plus payload in memory."],
      ["name-mangling", "Name Mangling", 2, "Encode overloads into linker symbols."],
      ["object-file", "Object File", 2, "Relocatable machine code waiting to link."],
    ],
    os: [
      ["context-switch", "Context Switch", 2, "Swap CPU state between threads."],
      ["preemption", "Preemption", 2, "Kernel pulls the clock on a hogging thread."],
      ["syscall", "System Call", 2, "User mode politely asks the kernel."],
      ["virtual-memory", "Virtual Memory", 2, "Every process dreams it owns the RAM."],
      ["page-fault", "Page Fault", 2, "Touch a page not mapped — kernel fetches or kills."],
      ["copy-on-write", "Copy-on-Write", 2, "Share pages until someone writes."],
      ["inode", "Inode", 2, "Unix file metadata without the name."],
      ["file-descriptor", "File Descriptor", 2, "Integer handle to an open kernel object."],
      ["epoll", "epoll", 3, "Linux edge-triggered readiness for thousands of sockets."],
      ["scheduler", "CPU Scheduler", 2, "Who runs next on a core."],
      ["mutex", "Mutex", 2, "Mutual exclusion — one thread in the room."],
      ["semaphore", "Semaphore", 2, "Counting gate for a pool of resources."],
      ["deadlock", "Deadlock", 2, "Everyone holds and waits — circular standstill."],
      ["thrashing", "Thrashing", 2, "Paging so hard the machine does nothing useful."],
      ["dma", "Direct Memory Access", 3, "Devices read RAM without bothering the CPU."],
      ["interrupt", "Hardware Interrupt", 2, "CPU drops everything for urgent device news."],
      ["kernel-module", "Kernel Module", 3, "Loadable driver code in ring 0."],
      ["container", "OS Container", 2, "Processes with namespaced views of the world."],
      ["cgroup", "cgroup", 3, "Cap CPU and memory for a group of processes."],
      ["fork-exec", "fork / exec", 2, "Clone then replace — Unix process birth."],
    ],
    networking: [
      ["tcp-handshake", "TCP Three-Way Handshake", 2, "SYN, SYN-ACK, ACK — session begins."],
      ["tcp-congestion", "TCP Congestion Control", 3, "Back off when the network says whoa."],
      ["udp", "UDP", 1, "Fire-and-forget datagrams."],
      ["dns", "DNS", 1, "Names to IPs via distributed caches."],
      ["http2", "HTTP/2", 2, "Multiplexed streams on one connection."],
      ["http3-quic", "HTTP/3 / QUIC", 3, "UDP-based transport with built-in TLS."],
      ["nat", "Network Address Translation", 2, "Private LAN shares one public IP."],
      ["bgp", "BGP", 3, "How the internet routes between autonomous systems."],
      ["subnet", "Subnet", 2, "IP range carved from a bigger block."],
      ["mtu", "MTU", 2, "Max packet size before fragmentation."],
      ["keepalive", "TCP Keepalive", 2, "Probe dead peers before you waste retries."],
      ["tls-1-3", "TLS 1.3", 2, "Fewer round trips, modern cipher suites."],
      ["reverse-proxy", "Reverse Proxy", 2, "Front door that load-balances backends."],
      ["anycast", "Anycast", 3, "Same IP announced from many places — nearest wins."],
      ["cdn", "Content Delivery Network", 2, "Cache static assets at the edge."],
      ["packet-sniffing", "Packet Capture", 2, "Wireshark sees what really flew."],
      ["vlan", "VLAN", 2, "Logical LANs on one physical switch."],
      ["vpn", "VPN", 2, "Encrypted tunnel through untrusted networks."],
      ["icmp", "ICMP", 2, "Ping and path diagnostics."],
      ["zero-copy", "Zero-Copy Networking", 3, "DMA from socket buffer to app without memcpy."],
    ],
    devpractice: [
      ["ci-cd", "CI/CD", 1, "Automate build, test, ship on every change."],
      ["git-rebase", "Git Rebase", 2, "Replay commits on a fresher base."],
      ["feature-flag", "Feature Flag", 2, "Ship code dark, light it up remotely."],
      ["trunk-based-dev", "Trunk-Based Development", 2, "Small diffs straight to main."],
      ["code-review", "Code Review", 1, "Human lint for logic and taste."],
      ["pair-programming", "Pair Programming", 1, "Two keyboards, one problem."],
      ["technical-debt", "Technical Debt", 1, "Shortcuts that charge interest later."],
      ["refactoring", "Refactoring", 2, "Change structure without changing behavior."],
      ["unit-test", "Unit Test", 1, "One function, controlled inputs, expected outputs."],
      ["integration-test", "Integration Test", 2, "Modules together in a realistic harness."],
      ["snapshot-test", "Snapshot Test", 2, "Diff UI output against a saved golden file."],
      ["contract-test", "Contract Test", 2, "Consumer and provider agree on an API shape."],
      ["observability", "Observability", 2, "Logs, metrics, traces — answer unknown unknowns."],
      ["sli-slo", "SLI / SLO", 2, "Measure reliability promises customers feel."],
      ["postmortem", "Blameless Postmortem", 2, "Learn from incidents without scapegoats."],
      ["semver", "Semantic Versioning", 1, "MAJOR.MINOR.PATCH tells breaking from safe."],
      ["changelog", "Changelog", 1, "Human-readable history of what shipped."],
      ["monorepo", "Monorepo", 2, "Many packages, one repo, shared tooling."],
      ["polyrepo", "Polyrepo", 2, "One service, one repo — autonomy over coupling."],
      ["agile-spike", "Spike", 2, "Time-boxed research before committing to build."],
    ],
    hardware: [
      ["cpu-cache", "CPU Cache", 2, "SRAM tiers hiding DRAM latency."],
      ["cache-line", "Cache Line", 2, "64-byte block that coherence tracks."],
      ["false-sharing", "False Sharing", 3, "Two threads ping different vars in one line."],
      ["branch-prediction", "Branch Prediction", 2, "Guess the jump before you know."],
      ["simd", "SIMD", 3, "One instruction, many numbers at once."],
      ["pipeline-stall", "Pipeline Stall", 3, "Bubble when dependency or miss stops the line."],
      ["out-of-order", "Out-of-Order Execution", 3, "CPU reorders ops while preserving semantics."],
      ["tlb", "Translation Lookaside Buffer", 3, "Cache for virtual-to-physical mappings."],
      ["numa", "NUMA", 3, "Memory nearer to one socket is faster."],
      ["gpu-wavefront", "GPU Wavefront", 3, "Lockstep threads on a SIMD lane."],
      ["vram", "Video RAM", 2, "Framebuffer and texture pool beside the GPU."],
      ["pcie", "PCIe", 2, "High-speed peripheral bus to CPU."],
      ["ssd-wear", "SSD Wear Leveling", 2, "Spread writes so cells retire evenly."],
      ["endianness", "Endianness", 2, "Byte order for multi-byte integers."],
      ["atomic-instruction", "Atomic Instruction", 3, "Read-modify-write without torn reads."],
      ["memory-barrier", "Memory Barrier", 3, "Fence reordering for lock-free code."],
      ["speculative-execution", "Speculative Execution", 3, "Execute ahead, squash if wrong."],
      ["meltdown-spectre", "Meltdown / Spectre", 3, "Speculation leaks data across boundaries."],
      ["riscv", "RISC-V", 2, "Open ISA modular like Lego for chips."],
      ["arm-big-little", "big.LITTLE", 2, "Performance cores plus efficient cores on one phone."],
    ],
  };

  // fix databases entry with wrong slug
  b.databases = b.databases.map((row) =>
    row[0] === "全文搜索" ? ["full-text-search", "Full-Text Search", row[2], row[3]] : row
  );

  return b;
}

function interleave(b) {
  const queues = Object.entries(b).map(([field, rows]) => ({
    field,
    items: rows.map(([slug, term, difficulty, hook]) => ({ slug, term, field, difficulty, hook })),
  }));

  const out = [];
  let lastField = null;
  let run = 0;

  while (queues.some((q) => q.items.length)) {
    queues.sort((a, b) => b.items.length - a.items.length);
    let picked = null;
    for (const q of queues) {
      if (!q.items.length) continue;
      if (q.field === lastField && run >= 2) continue;
      picked = q;
      break;
    }
    if (!picked) {
      picked = queues.find((q) => q.items.length);
    }
    const item = picked.items.shift();
    out.push(item);
    if (item.field === lastField) run += 1;
    else {
      lastField = item.field;
      run = 1;
    }
  }
  return out;
}

const termsPath = path.join(ROOT, "terms.json");

// Default category for a legacy `field` when an entry has none yet.
const FIELD_CATEGORY = {
  games: "graphics-games",
  distributed: "distributed-systems",
  compilers: "compilers",
  ux: "software-engineering-practice",
  languages: "programming-languages",
  web: "web",
  security: "security",
  algorithms: "algorithms-data-structures",
  hardware: "hardware-performance",
  databases: "databases",
  ml: "ml-ai",
  os: "operating-systems",
  networking: "networking",
  devpractice: "software-engineering-practice",
};

function main() {
  const b = buckets();
  for (const row of legacyQueue) {
    const [slug, term, field, difficulty, hook] = row;
    b[field].push([slug, term, difficulty, hook]);
  }

  const rest = interleave(b);
  // terms.json is the running backlog: keep each entry's published flag and
  // category, and keep entries appended directly to terms.json (not listed here).
  const existing = fs.existsSync(termsPath) ? JSON.parse(fs.readFileSync(termsPath, "utf8")) : [];
  const existingBySlug = new Map(existing.map((t) => [t.slug, t]));
  const manifest = JSON.parse(fs.readFileSync(path.join(ROOT, "manifest.json"), "utf8"));
  const publishedSlugs = new Set([
    ...seeds.filter((s) => s.published).map((s) => s.slug),
    ...existing.filter((t) => t.published === true).map((t) => t.slug),
    ...manifest.map((e) => e.slug),
  ]);
  const withMeta = (t) => {
    const prev = existingBySlug.get(t.slug);
    const out = { slug: t.slug, term: t.term, field: t.field };
    const category = prev?.category ?? FIELD_CATEGORY[t.field];
    if (category) out.category = category;
    out.difficulty = t.difficulty;
    out.hook = t.hook;
    out.published = publishedSlugs.has(t.slug);
    return out;
  };
  const generated = [
    ...seeds.map(({ published, ...t }) => withMeta(t)),
    ...rest.filter((t) => !seeds.some((s) => s.slug === t.slug)).map(withMeta),
  ];
  const generatedSlugs = new Set(generated.map((t) => t.slug));
  const terms = [...generated, ...existing.filter((t) => !generatedSlugs.has(t.slug))];

  if (terms.length < 300) {
    throw new Error(`Only ${terms.length} terms — need 300+`);
  }

  fs.writeFileSync(termsPath, JSON.stringify(terms, null, 2) + "\n");
  console.log(`Wrote terms.json with ${terms.length} entries`);
}

main();