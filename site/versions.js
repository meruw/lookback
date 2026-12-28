// The history of flowers4u, as Lookback found it: the versions that people could tell apart, which of its 247 commits
// each one was, and how many things it added, changed and removed.
export const COMMITS = 247;
export const VERSIONS = [
  [2, 0, 0, 0],
  [4, 1, 0, 0],
  [5, 3, 0, 0],
  [6, 6, 0, 0],
  [15, 7, 2, 4],
  [16, 0, 3, 0],
  [19, 0, 1, 0],
  [21, 0, 1, 0],
  [28, 5, 4, 7],
  [38, 0, 2, 0],
  [41, 2, 2, 0],
  [46, 1, 2, 1],
  [49, 0, 1, 0],
  [87, 2, 1, 0],
  [93, 0, 2, 1],
  [95, 3, 3, 2],
  [104, 0, 0, 0],
  [108, 4, 2, 0],
  [109, 0, 1, 0],
  [112, 1, 4, 3],
  [116, 1, 1, 0],
  [117, 0, 1, 1],
  [119, 0, 0, 1],
  [175, 0, 2, 0],
  [176, 0, 2, 0],
  [177, 0, 1, 0],
  [237, 0, 1, 1],
  [241, 1, 0, 1],
  [244, 0, 0, 1]
].map(([at, added, changed, removed]) => ({ at, added, changed, removed }));
