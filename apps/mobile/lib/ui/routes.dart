// Route helper: pushed screens slide horizontally like iOS on every
// platform (the theme also installs CupertinoPageTransitionsBuilder for the
// default route factories).
import 'package:flutter/cupertino.dart';
import 'package:flutter/material.dart';

Future<T?> pushRoute<T>(BuildContext context, WidgetBuilder builder) {
  if (Theme.of(context).platform == TargetPlatform.iOS) {
    return Navigator.of(context).push<T>(CupertinoPageRoute(builder: builder));
  }
  return Navigator.of(context).push<T>(MaterialPageRoute(builder: builder));
}
