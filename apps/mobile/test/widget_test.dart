import 'package:flutter_test/flutter_test.dart';
import 'package:hifz_mobile/main.dart';
import 'package:hifz_mobile/screens/reader_screen.dart';

void main() {
  testWidgets('reader screen renders mushaf scaffold', (tester) async {
    await tester.pumpWidget(const HifzApp());
    expect(find.byType(ReaderScreen), findsOneWidget);
    // Bottom bar: page indicator and mic control are present.
    expect(find.text('Page 1'), findsOneWidget);
    await tester.pump();
  });
}
