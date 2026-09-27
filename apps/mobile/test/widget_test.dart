import 'package:flutter_test/flutter_test.dart';
import 'package:hifz_mobile/main.dart';

void main() {
  testWidgets('home screen renders controls', (tester) async {
    await tester.pumpWidget(const HifzApp());
    expect(find.text('Download voice pack'), findsOneWidget);
    expect(find.text('Test with sample'), findsOneWidget);
  });
}
