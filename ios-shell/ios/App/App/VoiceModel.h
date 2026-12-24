#import <Foundation/Foundation.h>

NS_ASSUME_NONNULL_BEGIN

/// Runs the voice pack's audio model natively for the word-by-word engine: the
/// web app sends the sound features and gets each frame's letter probabilities.
/// Everything else (following, judging, display) stays in the web app.
@interface VoiceModel : NSObject
/// @param pack folder holding offline-recitation/ and native-voice/ (see scripts/bundle-web.mjs)
/// @param cache folder for the edited copy of the encoder
- (instancetype)initWithPack:(NSString *)pack cache:(NSString *)cache;
/// Loads the model on first use. Returns nil when it cannot run on this device.
- (nullable NSDictionary *)report;
/// [80 * frames] float32 in, [frames * vocab] float32 out; nil on failure.
- (nullable NSData *)run:(NSData *)features;
@end

NS_ASSUME_NONNULL_END
