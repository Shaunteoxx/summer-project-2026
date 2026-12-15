// A browser call that never answers must fail the run, naming where it was,
// instead of leaving `npm run make` hanging. `describe` is read when time runs
// out, so it can name the shot the recorder has reached by then.
export function withTimeout(work, ms, describe) {
  let timer;
  const expired = new Promise((_, reject) => {
    timer = setTimeout(() => reject(new Error(`${describe()} did not answer in ${ms / 1000} s`)), ms);
  });
  return Promise.race([work, expired]).finally(() => clearTimeout(timer));
}
