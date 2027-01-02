import assert from 'node:assert/strict'
import { it } from 'node:test'
import { actionFeedback } from '../src/actionFeedback.js'

it('reports an operational error with the action and a next step, not raw diagnostics', () => {
  assert.equal(actionFeedback('delete run', new Error('Stop the run before deleting it: fixture-private-path')),
    'Couldn’t delete the run. Wait for the simulation to stop or finish, then try again.')
  assert.match(actionFeedback('resume run', new Error('Select the original provider for this checkpoint.')), /provider and model settings/)
  assert.doesNotMatch(actionFeedback('test connection', new Error('{"secret":"fixture-key"}')), /fixture-key|\{/)
  assert.match(actionFeedback('search library', new TypeError('Failed to fetch')), /local studio/)
})