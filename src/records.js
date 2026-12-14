// Snapshots are append-only within one method and repetition. A single poll can
// deliver several improvements, or the entire experiment on a fast dataset.
export function newRecord(previousTrials, trials, metric) {
  const seen = previousTrials.length
  if (trials.length <= seen || trials.length < 2) return null

  const minimize = metric === 'mae' || metric === 'rmse'
  let best = trials[0].score
  let record = null
  for (const [i, trial] of trials.entries()) {
    if (!Number.isFinite(trial.score)) return null
    if (i < seen) {
      const previous = previousTrials[i]
      if (trial.index !== previous.index || trial.score !== previous.score) return null
    }
    if (minimize ? trial.score < best : trial.score > best) {
      best = trial.score
      if (i >= seen) record = trial
    }
  }
  return record
}
