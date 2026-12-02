import test from 'node:test'
import assert from 'node:assert/strict'
import { accessRoleLocked } from '../lib/access-lock'

test('without the Mitarbeiter tool in charge nothing is locked', () => {
  assert.equal(accessRoleLocked(false, true, 'monteur', 'planer'), false)
})

test('in charge: employee logins keep their role here, unchanged saves still work', () => {
  assert.equal(accessRoleLocked(true, true, 'monteur', 'planer'), true)
  assert.equal(accessRoleLocked(true, true, 'planer', 'planer'), false)
  assert.equal(accessRoleLocked(true, true, null, 'monteur'), false, 'a new login starts as monteur')
  assert.equal(accessRoleLocked(true, true, null, 'obermonteur'), true)
})

test('logins without an employee stay editable in the Einteilung', () => {
  assert.equal(accessRoleLocked(true, false, 'monteur', 'planer'), false)
})
