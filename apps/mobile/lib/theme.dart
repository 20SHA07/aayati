// Illuminated Manuscript theme — mirrors docs/design-system.md tokens:
// warm parchment light / warm ink dark, emerald primary + gold secondary,
// hairline borders, serif display type.
import 'package:flutter/cupertino.dart' show CupertinoPageTransitionsBuilder;
import 'package:flutter/material.dart';

/// Accent/extension colours that don't live on ColorScheme.
class HifzColors extends ThemeExtension<HifzColors> {
  const HifzColors({
    required this.gold,
    required this.goldSoft,
    required this.hairline,
    required this.line,
    required this.lineSoft,
    required this.muted,
    required this.surface2,
    required this.pageBg,
    required this.pageText,
  });

  final Color gold;
  final Color goldSoft;
  final Color hairline;
  final Color line;
  final Color lineSoft;
  final Color muted;
  final Color surface2;
  final Color pageBg;
  final Color pageText;

  static const light = HifzColors(
    gold: Color(0xFFB8892E),
    goldSoft: Color(0xFFF5E9CB),
    hairline: Color(0x73B8892E), // rgba(184,137,46,.45)
    line: Color(0xFFDCD1BC),
    lineSoft: Color(0xFFEAE2D1),
    muted: Color(0xFF7B7261),
    surface2: Color(0xFFF3ECDD),
    pageBg: Color(0xFFFBF6EA),
    pageText: Color(0xFF1A1714),
  );

  static const dark = HifzColors(
    gold: Color(0xFFD8B25E),
    goldSoft: Color(0xFF3A3020),
    hairline: Color(0x59D8B25E), // rgba(216,178,94,.35)
    line: Color(0xFF352E25),
    lineSoft: Color(0xFF28231C),
    muted: Color(0xFF9C927F),
    surface2: Color(0xFF252119),
    pageBg: Color(0xFF15130F),
    pageText: Color(0xFFEFE7D6),
  );

  @override
  HifzColors copyWith({
    Color? gold,
    Color? goldSoft,
    Color? hairline,
    Color? line,
    Color? lineSoft,
    Color? muted,
    Color? surface2,
    Color? pageBg,
    Color? pageText,
  }) =>
      HifzColors(
        gold: gold ?? this.gold,
        goldSoft: goldSoft ?? this.goldSoft,
        hairline: hairline ?? this.hairline,
        line: line ?? this.line,
        lineSoft: lineSoft ?? this.lineSoft,
        muted: muted ?? this.muted,
        surface2: surface2 ?? this.surface2,
        pageBg: pageBg ?? this.pageBg,
        pageText: pageText ?? this.pageText,
      );

  @override
  HifzColors lerp(HifzColors? other, double t) => other == null
      ? this
      : HifzColors(
          gold: Color.lerp(gold, other.gold, t)!,
          goldSoft: Color.lerp(goldSoft, other.goldSoft, t)!,
          hairline: Color.lerp(hairline, other.hairline, t)!,
          line: Color.lerp(line, other.line, t)!,
          lineSoft: Color.lerp(lineSoft, other.lineSoft, t)!,
          muted: Color.lerp(muted, other.muted, t)!,
          surface2: Color.lerp(surface2, other.surface2, t)!,
          pageBg: Color.lerp(pageBg, other.pageBg, t)!,
          pageText: Color.lerp(pageText, other.pageText, t)!,
        );
}

extension HifzColorsX on BuildContext {
  HifzColors get hifz {
    final theme = Theme.of(this);
    return theme.extension<HifzColors>() ??
        (theme.brightness == Brightness.dark
            ? HifzColors.dark
            : HifzColors.light);
  }
}

/// Display serif — Georgia ships on iOS and most desktops; serif fallback
/// covers platforms missing it.
TextStyle hifzDisplayStyle(double size,
        {Color? color, FontWeight? weight}) =>
    TextStyle(
      fontFamily: 'Georgia',
      fontFamilyFallback: const ['Times New Roman', 'serif'],
      fontSize: size,
      fontWeight: weight ?? FontWeight.w600,
      letterSpacing: -0.4,
      color: color,
    );

TextStyle hifzDisplay(BuildContext context, double size) =>
    hifzDisplayStyle(size, color: Theme.of(context).colorScheme.onSurface);

TextStyle hifzOverline(BuildContext context) => TextStyle(
      fontSize: 11,
      fontWeight: FontWeight.w600,
      letterSpacing: 0.9,
      color: Theme.of(context).colorScheme.onSurfaceVariant,
    );

class HifzTheme {
  const HifzTheme._();

  static ColorScheme _scheme(Brightness b) {
    final dark = b == Brightness.dark;
    return ColorScheme(
      brightness: b,
      surface: dark ? const Color(0xFF131110) : const Color(0xFFF5EFE3),
      surfaceContainerLowest:
          dark ? const Color(0xFF1C1916) : const Color(0xFFFFFCF5),
      surfaceContainerLow:
          dark ? const Color(0xFF1C1916) : const Color(0xFFFFFCF5),
      surfaceContainer:
          dark ? const Color(0xFF252119) : const Color(0xFFF3ECDD),
      surfaceContainerHigh:
          dark ? const Color(0xFF302A22) : const Color(0xFFE8DFCB),
      surfaceContainerHighest:
          dark ? const Color(0xFF302A22) : const Color(0xFFE8DFCB),
      outline: dark ? const Color(0xFF352E25) : const Color(0xFFDCD1BC),
      outlineVariant:
          dark ? const Color(0xFF28231C) : const Color(0xFFEAE2D1),
      onSurface: dark ? const Color(0xFFF2EBDD) : const Color(0xFF1E1B17),
      onSurfaceVariant:
          dark ? const Color(0xFF9C927F) : const Color(0xFF7B7261),
      primary: dark ? const Color(0xFF5FB98E) : const Color(0xFF1F6F50),
      onPrimary: dark ? const Color(0xFF0F2A1E) : const Color(0xFFFFFFFF),
      primaryContainer:
          dark ? const Color(0xFF1B3328) : const Color(0xFFDDEEE4),
      onPrimaryContainer:
          dark ? const Color(0xFF5FB98E) : const Color(0xFF1F6F50),
      secondary: dark ? const Color(0xFFD8B25E) : const Color(0xFFB8892E),
      onSecondary: dark ? const Color(0xFF0F2A1E) : const Color(0xFFFFFFFF),
      secondaryContainer:
          dark ? const Color(0xFF3A3020) : const Color(0xFFF5E9CB),
      onSecondaryContainer:
          dark ? const Color(0xFFF2EBDD) : const Color(0xFF1E1B17),
      error: dark ? const Color(0xFFE07A7A) : const Color(0xFFA63A3A),
      onError: const Color(0xFFFFFFFF),
      errorContainer:
          dark ? const Color(0xFF3A1F1F) : const Color(0xFFF6E0DE),
      onErrorContainer:
          dark ? const Color(0xFFF2EBDD) : const Color(0xFF1E1B17),
    );
  }

  static ThemeData _build(Brightness b) {
    final dark = b == Brightness.dark;
    final scheme = _scheme(b);
    final base = ThemeData(brightness: b, useMaterial3: true);
    TextStyle display(double size, {FontWeight? w}) =>
        hifzDisplayStyle(size, color: scheme.onSurface, weight: w);
    return base.copyWith(
      colorScheme: scheme,
      splashFactory: NoSplash.splashFactory,
      scaffoldBackgroundColor: scheme.surface,
      extensions: [dark ? HifzColors.dark : HifzColors.light],
      textTheme: base.textTheme.copyWith(
        displayLarge: display(57),
        displayMedium: display(45),
        displaySmall: display(36),
        headlineLarge: display(32),
        headlineMedium: display(30),
        headlineSmall: display(24),
        titleLarge: display(20, w: FontWeight.w600),
      ),
      cardTheme: CardThemeData(
        elevation: 0,
        margin: EdgeInsets.zero,
        color: scheme.surfaceContainerLow,
        shape: RoundedRectangleBorder(
          borderRadius: BorderRadius.circular(14),
          side: BorderSide(color: scheme.outline),
        ),
      ),
      appBarTheme: AppBarTheme(
        backgroundColor: scheme.surface,
        surfaceTintColor: Colors.transparent,
        elevation: 0,
        scrolledUnderElevation: 0,
        centerTitle: false,
        foregroundColor: scheme.onSurface,
        titleTextStyle: display(22),
      ),
      filledButtonTheme: FilledButtonThemeData(
        style: FilledButton.styleFrom(
          minimumSize: const Size(0, 48),
          shape: const StadiumBorder(),
          textStyle: const TextStyle(fontWeight: FontWeight.w600),
        ),
      ),
      outlinedButtonTheme: OutlinedButtonThemeData(
        style: OutlinedButton.styleFrom(
          minimumSize: const Size(0, 48),
          shape: const StadiumBorder(),
          side: BorderSide(color: scheme.outline),
        ),
      ),
      segmentedButtonTheme: const SegmentedButtonThemeData(
        style: ButtonStyle(
          shape: WidgetStatePropertyAll(StadiumBorder()),
        ),
      ),
      navigationBarTheme: NavigationBarThemeData(
        height: 64,
        backgroundColor: scheme.surfaceContainerLow,
        indicatorColor: scheme.primaryContainer,
        labelTextStyle: WidgetStatePropertyAll(TextStyle(
          fontSize: 11,
          color: scheme.onSurfaceVariant,
        )),
      ),
      bottomSheetTheme: BottomSheetThemeData(
        backgroundColor: scheme.surfaceContainerLow,
        showDragHandle: true,
        dragHandleColor: scheme.outline,
        shape: const RoundedRectangleBorder(
          borderRadius: BorderRadius.vertical(top: Radius.circular(28)),
        ),
      ),
      dialogTheme: DialogThemeData(
        backgroundColor: scheme.surfaceContainerLow,
        shape: RoundedRectangleBorder(
            borderRadius: BorderRadius.circular(20)),
      ),
      listTileTheme: ListTileThemeData(
        minTileHeight: 60,
        minVerticalPadding: 10,
        iconColor: scheme.primary,
        shape: RoundedRectangleBorder(
            borderRadius: BorderRadius.circular(14)),
      ),
      dividerTheme: DividerThemeData(
        color: scheme.outline,
        thickness: 1,
        space: 1,
      ),
      switchTheme: SwitchThemeData(
        thumbColor: WidgetStateProperty.resolveWith((states) =>
            states.contains(WidgetState.selected) ? scheme.onPrimary : null),
        trackColor: WidgetStateProperty.resolveWith((states) =>
            states.contains(WidgetState.selected) ? scheme.primary : null),
      ),
      progressIndicatorTheme: ProgressIndicatorThemeData(
        color: scheme.primary,
        linearTrackColor: scheme.surfaceContainerHighest,
      ),
      inputDecorationTheme: InputDecorationTheme(
        filled: true,
        fillColor: scheme.surfaceContainerLow,
        border: OutlineInputBorder(
          borderRadius: BorderRadius.circular(10),
          borderSide: BorderSide(color: scheme.outline),
        ),
        enabledBorder: OutlineInputBorder(
          borderRadius: BorderRadius.circular(10),
          borderSide: BorderSide(color: scheme.outline),
        ),
        focusedBorder: OutlineInputBorder(
          borderRadius: BorderRadius.circular(10),
          borderSide: BorderSide(color: scheme.primary),
        ),
      ),
      pageTransitionsTheme: const PageTransitionsTheme(builders: {
        TargetPlatform.iOS: CupertinoPageTransitionsBuilder(),
        TargetPlatform.android: CupertinoPageTransitionsBuilder(),
      }),
    );
  }

  static ThemeData light() => _build(Brightness.light);
  static ThemeData dark() => _build(Brightness.dark);
}
