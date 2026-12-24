#!/bin/sh
# Microsoft's ONNX Runtime for iPhone (and for the Mac, for the check), from the
# official NuGet package, into ios/App/Frameworks. The checksum is NuGet's own.
set -eu
VERSION=1.32.0
SHA512='fj2P9s5o2s5MvwwdDiCF4frwXUJed1gLh1wb0igCUnonbrvfoHMmAFtaj9atgYbBflcQtE3FQ6zGv/s75FQEsQ=='
cd "$(dirname "$0")/.."
work=$(mktemp -d)
curl -fsSL -o "$work/package.zip" "https://api.nuget.org/v3-flatcontainer/microsoft.ml.onnxruntime/$VERSION/microsoft.ml.onnxruntime.$VERSION.nupkg"
[ "$(openssl dgst -sha512 -binary "$work/package.zip" | openssl base64 -A)" = "$SHA512" ] || { echo 'ONNX Runtime does not match its published checksum' >&2; exit 1; }
unzip -q "$work/package.zip" 'runtimes/ios/*' 'runtimes/osx-arm64/*' 'buildTransitive/native/include/*' -d "$work" || [ $? -eq 11 ]
rm -rf ios/App/Frameworks
mkdir -p ios/App/Frameworks/mac
unzip -q "$work/runtimes/ios/native/onnxruntime.xcframework.zip" -d "$work/ios"
mv "$(find "$work/ios" -type d -name onnxruntime.xcframework | head -1)" ios/App/Frameworks/
cp "$work"/runtimes/osx-arm64/native/* ios/App/Frameworks/mac/
rm -rf "$work"
find ios/App/Frameworks -maxdepth 3
