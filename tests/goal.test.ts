import { expect, test } from 'vitest';
import { goalText, leadBrief, withoutBrief } from '../shared/goal.ts';

test('the lead is told who may help, or may choose', () => {
  expect(leadBrief(['baker', 'writer', 'checker'])).toContain('baker, writer and checker');
  expect(leadBrief(['baker'])).toContain('team members: baker.');
  expect(leadBrief([])).toContain('who fit it best');
});

test('the chat shows your own words and keeps what comes after the rules', () => {
  expect(withoutBrief(goalText('A winter menu\n', ['baker']))).toBe('A winter menu\n\nFor the whole team.');
  expect(withoutBrief(`${goalText('A menu', [])}\n\nRead these documents first:\n- a`)).toBe('A menu\n\nFor the whole team.\n\nRead these documents first:\n- a');
  expect(withoutBrief('You lead this job. Work like this:\nmy way')).toBe('You lead this job. Work like this:\nmy way');
  expect(withoutBrief('Hi\n\nYou lead this job. Work like this:\nmy way')).toBe('Hi\n\nYou lead this job. Work like this:\nmy way');
});
