// Lifecycle hardening for the tajweed drill: backgrounding the app must
// discard any in-memory recording without throwing. The record/just_audio
// platform channels are absent in tests, so any plugin call surfaces as a
// MissingPluginException — the drill must swallow those.
import 'dart:io';

import 'package:flutter/widgets.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:hifz_mobile/tajweed/tajweed_drill_sheet.dart';
import 'package:hifz_mobile/tajweed/tajweed_store.dart';

void main() {
  testWidgets('pausing the app does not throw and leaves no recording', (tester) async {
    final file = File('${Directory.systemTemp.path}/tajweed-drill-lifecycle-${DateTime.now().microsecondsSinceEpoch}.json');
    final store = TajweedStore.at(file);
    await tester.pumpWidget(Directionality(
      textDirection: TextDirection.ltr,
      child: TajweedDrillSheet(chapterId: 1, store: store, reciterSlug: 'alafasy'),
    ));
    await tester.pump();
    tester.binding.handleAppLifecycleStateChanged(AppLifecycleState.paused);
    await tester.pump();
    // The sheet still renders (empty markup → unavailable message) and never
    // shows a live 'Stop' record button.
    expect(find.text('Stop'), findsNothing);
    if (file.existsSync()) file.deleteSync();
  });
}
