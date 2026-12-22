// Aayati theme — mirrors apps/web/app/theme.css tokens:
// soft paper light / soft sage dark, green primary + gold secondary,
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
    gold: Color(0xFF8A7440),
    goldSoft: Color(0xFFF1EBD8),
    hairline: Color(0x738A7440),
    line: Color(0xFFE4E1D5),
    lineSoft: Color(0xFFEDEBE1),
    muted: Color(0xFF686B63),
    surface2: Color(0xFFEFEDE4),
    pageBg: Color(0xFFFCFBF7),
    pageText: Color(0xFF2C302B),
  );

  static const dark = HifzColors(
    gold: Color(0xFFC9B47E),
    goldSoft: Color(0xFF332F22),
    hairline: Color(0x59C9B47E),
    line: Color(0xFF2F3A32),
    lineSoft: Color(0xFF232B25),
    muted: Color(0xFF99A299),
    surface2: Color(0xFF232B25),
    pageBg: Color(0xFF131714),
    pageText: Color(0xFFEBEAE2),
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

/// The web app sets one family, Inter, for headings and body alike.
const hifzFont = 'Inter';
const hifzFontFallback = ['InterExt', 'Noto Naskh Arabic'];

TextStyle hifzDisplayStyle(double size,
        {Color? color, FontWeight? weight}) =>
    TextStyle(
      fontFamily: hifzFont,
      fontFamilyFallback: hifzFontFallback,
      fontSize: size,
      fontWeight: weight ?? FontWeight.w600,
      letterSpacing: size >= 24 ? -0.5 : -0.2,
      color: color,
    );

TextStyle hifzDisplay(BuildContext context, double size) =>
    hifzDisplayStyle(size, color: Theme.of(context).colorScheme.onSurface);

TextStyle hifzOverline(BuildContext context) => TextStyle(
      fontFamily: hifzFont,
      fontFamilyFallback: hifzFontFallback,
      fontSize: 12,
      fontWeight: FontWeight.w500,
      letterSpacing: 0,
      color: Theme.of(context).colorScheme.onSurfaceVariant,
    );

class HifzTheme {
  const HifzTheme._();

  static ColorScheme _scheme(Brightness b) {
    final dark = b == Brightness.dark;
    return ColorScheme(
      brightness: b,
      surface: dark ? const Color(0xFF131714) : const Color(0xFFF5F3EC),
      surfaceContainerLowest: dark ? const Color(0xFF1B211D) : const Color(0xFFFCFBF7),
      surfaceContainerLow: dark ? const Color(0xFF1B211D) : const Color(0xFFFCFBF7),
      surfaceContainer: dark ? const Color(0xFF232B25) : const Color(0xFFEFEDE4),
      surfaceContainerHigh: dark ? const Color(0xFF2F3A32) : const Color(0xFFE6E3D8),
      surfaceContainerHighest: dark ? const Color(0xFF2F3A32) : const Color(0xFFE6E3D8),
      outline: dark ? const Color(0xFF2F3A32) : const Color(0xFFE4E1D5),
      outlineVariant: dark ? const Color(0xFF232B25) : const Color(0xFFEDEBE1),
      onSurface: dark ? const Color(0xFFEBEAE2) : const Color(0xFF2C302B),
      onSurfaceVariant: dark ? const Color(0xFF99A299) : const Color(0xFF686B63),
      primary: dark ? const Color(0xFF9DC7A6) : const Color(0xFF3F6F52),
      onPrimary: dark ? const Color(0xFF14241A) : const Color(0xFFFFFFFF),
      primaryContainer: dark ? const Color(0xFF24332A) : const Color(0xFFE0EBE1),
      onPrimaryContainer: dark ? const Color(0xFF9DC7A6) : const Color(0xFF3F6F52),
      secondary: dark ? const Color(0xFFC9B47E) : const Color(0xFF8A7440),
      onSecondary: dark ? const Color(0xFF14241A) : const Color(0xFFFFFFFF),
      secondaryContainer: dark ? const Color(0xFF332F22) : const Color(0xFFF1EBD8),
      onSecondaryContainer: dark ? const Color(0xFFEBEAE2) : const Color(0xFF2C302B),
      error: dark ? const Color(0xFFE07A7A) : const Color(0xFFA63A3A),
      onError: const Color(0xFFFFFFFF),
      errorContainer: dark ? const Color(0xFF3A1F1F) : const Color(0xFFF6E0DE),
      onErrorContainer: dark ? const Color(0xFFEBEAE2) : const Color(0xFF2C302B),
    );
  }

  static ThemeData _build(Brightness b) {
    final dark = b == Brightness.dark;
    final scheme = _scheme(b);
    final base = ThemeData(
        brightness: b,
        useMaterial3: true,
        fontFamily: hifzFont,
        fontFamilyFallback: hifzFontFallback);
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
          textStyle: const TextStyle(
              fontFamily: hifzFont,
              fontFamilyFallback: hifzFontFallback,
              fontSize: 15,
              fontWeight: FontWeight.w600),
        ),
      ),
      outlinedButtonTheme: OutlinedButtonThemeData(
        style: OutlinedButton.styleFrom(
          minimumSize: const Size(0, 48),
          shape: const StadiumBorder(),
          foregroundColor: scheme.onSurface,
          side: BorderSide(color: scheme.onSurfaceVariant.withValues(alpha: 0.55)),
          textStyle: const TextStyle(
              fontFamily: hifzFont,
              fontFamilyFallback: hifzFontFallback,
              fontSize: 15,
              fontWeight: FontWeight.w600),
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
          fontFamily: hifzFont,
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
