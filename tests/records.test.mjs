import assert from 'node:assert/strict'
import test from 'node:test'
import { newRecord } from '../src/records.js'

const trials = (...scores) => scores.map((score, i) => ({ index: i + 1, score }))

test('the first trial establishes a baseline, even when polling starts empty', () => {
  assert.equal(newRecord([], [], 'accuracy'), null)
  assert.equal(newRecord([], trials(0.91), 'accuracy'), null)
  assert.equal(newRecord([], trials(0.91, 0.91, 0.8), 'accuracy'), null)
})

test('an entire run received in one poll returns its last strict record', () => {
  const current = trials(0.81, 0.84, 0.82, 0.9, 0.9, 0.86)
  assert.equal(newRecord([], current, 'accuracy'), current[3])
})

test('a recovery below the previous best or a tie is not a record', () => {
  const previous = trials(0.75, 0.9, 0.6)
  assert.equal(newRecord(previous, trials(0.75, 0.9, 0.6, 0.8, 0.9), 'f1'), null)
})

test('batched appends compare raw scores and preserve the winning trial object', () => {
  const current = trials(0.8, 0.9, 0.900001, 0.900002, 0.9)
  current[3].params = { max_depth: 6 }
  const previous = trials(0.8, 0.9)
  for (const metric of ['accuracy', 'precision', 'recall', 'f1']) {
    assert.equal(newRecord(previous, current, metric), current[3])
  }
})

test('negative R² still improves upwards', () => {
  const current = trials(-2, -1.5, -1.7)
  assert.equal(newRecord(trials(-2), current, 'r2'), current[1])
})

test('MAE and RMSE improve downwards, including zero, and ignore subsequent ties', () => {
  const current = trials(9, 7, 8, 4, 0, 0, 2)
  for (const metric of ['mae', 'rmse']) {
    assert.equal(newRecord(trials(9, 7), current, metric), current[4])
    assert.equal(newRecord(current.slice(0, 5), current, metric), null)
  }
})

test('repeated, shorter, and inconsistent snapshots never announce a record', () => {
  const previous = trials(0.7, 0.8)
  assert.equal(newRecord(previous, trials(0.7, 0.8), 'accuracy'), null)
  assert.equal(newRecord(previous, trials(0.7), 'accuracy'), null)
  assert.equal(newRecord(previous, trials(0.6, 0.8, 0.9), 'accuracy'), null)
  const changed = trials(0.7, 0.8, 0.9)
  changed[1].index = 8
  assert.equal(newRecord(previous, changed, 'accuracy'), null)
  assert.equal(newRecord(previous, trials(0.7, 0.8, Infinity), 'accuracy'), null)
})
