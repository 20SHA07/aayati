import 'package:flutter/material.dart';

import 'screens/reader_screen.dart';

void main() => runApp(const HifzApp());

class HifzApp extends StatelessWidget {
  const HifzApp({super.key});

  @override
  Widget build(BuildContext context) {
    return MaterialApp(
      title: 'Hifz recitation',
      theme: ThemeData(colorSchemeSeed: Colors.teal, useMaterial3: true),
      home: const ReaderScreen(),
    );
  }
}
