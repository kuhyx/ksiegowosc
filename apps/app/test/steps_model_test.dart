// The step lists' model: what it reads from the server.
import 'package:flutter_test/flutter_test.dart';
import 'package:ksiegowosc_app/steps.dart';

void main() {
  test('Steps.fromJson: marks, an unknown one as info, the first to do', () {
    final s = Steps.fromJson({
      'title': 'T',
      'steps': [
        {
          'title': 'a',
          'state': 'done',
          'links': [
            {'label': 'L', 'url': 'https://x.test'},
            'not a map',
          ],
        },
        {'title': 'b', 'state': 'odd'},
        {
          'title': 'c',
          'state': 'todo',
          'due': '2027-01-05',
          'action': {
            'label': 'Do',
            'path': '/p',
            'input': {'label': 'Key'},
          },
        },
      ],
    });
    expect(
      [for (final x in s.steps) x.state],
      [StepMark.done, StepMark.info, StepMark.todo],
    );
    expect(s.next, 2);
    expect(s.steps.first.links.single.url, 'https://x.test');
    expect([s.intro, s.source, s.warnings], ['', '', isEmpty]);
    final a = s.steps.last.action!;
    expect([a.label, a.path, a.input, a.hint], ['Do', '/p', 'Key', null]);
    expect(s.steps.first.action, isNull);
    final bare = Steps.fromJson(const {'title': 'x'});
    expect([bare.steps, bare.next], [isEmpty, -1]);
  });
}
