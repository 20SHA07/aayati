#import "VoiceModel.h"
#if __has_include(<onnxruntime/onnxruntime_c_api.h>)
#include <onnxruntime/onnxruntime_c_api.h>
#else
#include "onnxruntime_c_api.h"
#endif
#include <algorithm>
#include <chrono>
#include <vector>

static const int64_t kBands = 80;
static double now() { return std::chrono::duration<double, std::milli>(std::chrono::steady_clock::now().time_since_epoch()).count(); }

@implementation VoiceModel {
    NSString *_pack, *_cache;
    const OrtApi *_api;
    OrtEnv *_env;
    OrtSession *_encoder, *_head;
    OrtMemoryInfo *_memory;
    NSDictionary *_report;
    BOOL _tried;
}

- (instancetype)initWithPack:(NSString *)pack cache:(NSString *)cache {
    if ((self = [super init])) { _pack = pack; _cache = cache; }
    return self;
}

/// True when the call worked; the runtime's message is logged otherwise.
- (BOOL)ok:(OrtStatus *)status {
    if (!status) return YES;
    NSLog(@"[voice] %s", _api->GetErrorMessage(status));
    _api->ReleaseStatus(status);
    return NO;
}

/// The packed encoder reads 70 steps of empty history on every pass. The web app
/// edits that away in memory (short-encoder.mjs); the same edits are listed in
/// native-voice.json and made once to a copy.
- (nullable NSString *)editedEncoder:(NSDictionary *)settings {
    NSFileManager *files = NSFileManager.defaultManager;
    NSString *name = [NSString stringWithFormat:@"voice-%@.onnx", settings[@"packVersion"]];
    NSString *path = [_cache stringByAppendingPathComponent:name];
    if ([files fileExistsAtPath:path]) return path;
    [files createDirectoryAtPath:_cache withIntermediateDirectories:YES attributes:nil error:nil];
    for (NSString *old in [files contentsOfDirectoryAtPath:_cache error:nil])
        if ([old hasPrefix:@"voice-"]) [files removeItemAtPath:[_cache stringByAppendingPathComponent:old] error:nil];
    NSString *partial = [path stringByAppendingString:@".part"];
    NSError *error = nil;
    if (![files copyItemAtPath:[_pack stringByAppendingPathComponent:@"offline-recitation/models/encoder.onnx"] toPath:partial error:&error]) { NSLog(@"[voice] %@", error); return nil; }
    [files setAttributes:@{NSFilePosixPermissions: @0644} ofItemAtPath:partial error:nil];
    NSFileHandle *handle = [NSFileHandle fileHandleForWritingAtPath:partial];
    if (!handle) return nil;
    for (NSArray<NSNumber *> *edit in settings[@"encoderEdits"]) {
        uint8_t value = edit[1].unsignedCharValue;
        if (![handle seekToOffset:edit[0].unsignedLongLongValue error:&error] || ![handle writeData:[NSData dataWithBytes:&value length:1] error:&error]) { NSLog(@"[voice] %@", error); return nil; }
    }
    if (![handle closeAndReturnError:&error] || ![files moveItemAtPath:partial toPath:path error:&error]) { NSLog(@"[voice] %@", error); return nil; }
    return path;
}

- (nullable OrtSession *)open:(NSString *)path threads:(int)threads {
    OrtSessionOptions *options = nullptr;
    OrtSession *session = nullptr;
    if (![self ok:_api->CreateSessionOptions(&options)]) return nullptr;
    BOOL ready = [self ok:_api->SetIntraOpNumThreads(options, threads)]
        && [self ok:_api->SetSessionGraphOptimizationLevel(options, ORT_ENABLE_ALL)]
        && [self ok:_api->CreateSession(_env, path.fileSystemRepresentation, options, &session)];
    _api->ReleaseSessionOptions(options);
    return ready ? session : nullptr;
}

/// Median time of a three-second look, in milliseconds.
- (double)timeEncoder {
    NSMutableData *quiet = [NSMutableData dataWithLength:kBands * 350 * sizeof(float)];
    std::vector<double> times;
    for (int i = 0; i < 6; i += 1) {
        double began = now();
        if (![self infer:quiet]) return INFINITY;
        times.push_back(now() - began);
    }
    std::sort(times.begin() + 1, times.end());      // the first run also sets up memory
    return times[3];
}

- (nullable NSDictionary *)report {
    @synchronized (self) {
        if (_tried) return _report;
        _tried = YES;
        double began = now();
        NSData *json = [NSData dataWithContentsOfFile:[_pack stringByAppendingPathComponent:@"native-voice/native-voice.json"]];
        NSDictionary *settings = json ? [NSJSONSerialization JSONObjectWithData:json options:0 error:nil] : nil;
        if (![settings isKindOfClass:NSDictionary.class]) return nil;
        _api = OrtGetApiBase()->GetApi(ORT_API_VERSION);
        if (!_api || ![self ok:_api->CreateEnv(ORT_LOGGING_LEVEL_ERROR, "aayati", &_env)]
            || ![self ok:_api->CreateCpuMemoryInfo(OrtArenaAllocator, OrtMemTypeDefault, &_memory)]) return nil;
        NSString *encoder = [self editedEncoder:settings];
        if (!encoder) return nil;
        _head = [self open:[_pack stringByAppendingPathComponent:@"native-voice/head.onnx"] threads:1];
        if (!_head) return nil;
        // Fast and slow cores differ between iPhones, so the best number of
        // threads is measured once per phone and pack, then remembered.
        NSString *key = [NSString stringWithFormat:@"voice-threads-%@", settings[@"packVersion"]];
        int threads = (int)[NSUserDefaults.standardUserDefaults integerForKey:key];
        double best = INFINITY;
        if (threads > 0) {
            _encoder = [self open:encoder threads:threads];
            if (_encoder) best = [self timeEncoder];
        } else {
            int cores = (int)NSProcessInfo.processInfo.activeProcessorCount;
            for (int count : {2, 3, 4}) {
                if (count > cores) break;
                OrtSession *kept = _encoder;
                _encoder = [self open:encoder threads:count];
                double time = _encoder ? [self timeEncoder] : INFINITY;
                NSLog(@"[voice] %d threads: %.0f ms", count, time);
                OrtSession *drop = kept;
                // More threads cost battery and heat: they must be clearly faster.
                if (time < best * 0.92) { best = time; threads = count; }
                else { drop = _encoder; _encoder = kept; }
                if (drop) _api->ReleaseSession(drop);
            }
            if (best < INFINITY) [NSUserDefaults.standardUserDefaults setInteger:threads forKey:key];
        }
        if (!_encoder || best == INFINITY) return nil;
        _report = @{@"ready": @YES, @"packVersion": settings[@"packVersion"], @"threads": @(threads), @"runMs": @(round(best)), @"loadMs": @(round(now() - began))};
        return _report;
    }
}

- (nullable NSData *)run:(NSData *)features {
    @synchronized (self) { return self.report ? [self infer:features] : nil; }
}

- (nullable NSData *)infer:(NSData *)features {
    int64_t frames = (int64_t)(features.length / sizeof(float)) / kBands;
    if (frames < 1 || features.length != (NSUInteger)(frames * kBands) * sizeof(float)) return nil;
    const int64_t shape[] = {1, kBands, frames}, one[] = {1};
    OrtValue *inputs[2] = {nullptr, nullptr}, *encoded = nullptr, *scores = nullptr;
    const char *inputNames[] = {"audio_signal", "length"}, *encodedName[] = {"outputs"}, *headInput[] = {"encoded"}, *headOutput[] = {"logProbs"};
    NSData *result = nil;
    OrtTensorTypeAndShapeInfo *info = nullptr;
    size_t count = 0;
    void *values = nullptr;
    if ([self ok:_api->CreateTensorWithDataAsOrtValue(_memory, (void *)features.bytes, features.length, shape, 3, ONNX_TENSOR_ELEMENT_DATA_TYPE_FLOAT, &inputs[0])]
        && [self ok:_api->CreateTensorWithDataAsOrtValue(_memory, &frames, sizeof(frames), one, 1, ONNX_TENSOR_ELEMENT_DATA_TYPE_INT64, &inputs[1])]
        && [self ok:_api->Run(_encoder, nullptr, inputNames, inputs, 2, encodedName, 1, &encoded)]
        && [self ok:_api->Run(_head, nullptr, headInput, &encoded, 1, headOutput, 1, &scores)]
        && [self ok:_api->GetTensorTypeAndShape(scores, &info)]
        && [self ok:_api->GetTensorShapeElementCount(info, &count)]
        && [self ok:_api->GetTensorMutableData(scores, &values)])
        result = [NSData dataWithBytes:values length:count * sizeof(float)];
    if (info) _api->ReleaseTensorTypeAndShapeInfo(info);
    for (OrtValue *value : {inputs[0], inputs[1], encoded, scores}) if (value) _api->ReleaseValue(value);
    return result;
}
@end
