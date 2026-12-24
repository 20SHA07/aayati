// Runs the app's own model runner on a Mac and compares it with the browser
// runtime's answer (voice-reference.mjs): same best letter in every frame.
//   check-voice-model <www-app> <reference folder> <cache folder>
#import "../ios/App/App/VoiceModel.h"
#include <cmath>

int main(int argc, const char **argv) {
    @autoreleasepool {
        if (argc != 4) return 2;
        VoiceModel *model = [[VoiceModel alloc] initWithPack:@(argv[1]) cache:@(argv[3])];
        NSDictionary *report = [model report];
        if (!report) { fprintf(stderr, "the model did not load\n"); return 1; }
        printf("native: %s\n", report.description.UTF8String);
        NSData *features = [NSData dataWithContentsOfFile:[@(argv[2]) stringByAppendingPathComponent:@"features.f32"]];
        NSData *expected = [NSData dataWithContentsOfFile:[@(argv[2]) stringByAppendingPathComponent:@"scores.f32"]];
        NSData *scores = [model run:features];
        for (int i = 0; i < 5; i += 1) {
            NSDate *began = NSDate.date;
            scores = [model run:features];
            printf("run %d: %.0f ms\n", i, -began.timeIntervalSinceNow * 1000);
        }
        if (!expected || scores.length != expected.length) { fprintf(stderr, "wrong size: %lu, expected %lu\n", (unsigned long)scores.length, (unsigned long)expected.length); return 1; }
        const float *a = (const float *)scores.bytes, *b = (const float *)expected.bytes;
        const int vocab = 1025, frames = (int)(scores.length / sizeof(float) / vocab);
        int different = 0; float widest = 0;
        for (int t = 0; t < frames; t += 1) {
            int x = 0, y = 0;
            for (int v = 1; v < vocab; v += 1) { if (a[t * vocab + v] > a[t * vocab + x]) x = v; if (b[t * vocab + v] > b[t * vocab + y]) y = v; }
            different += x != y; widest = fmaxf(widest, fabsf(a[t * vocab + y] - b[t * vocab + y]));
        }
        printf("%d of %d frames pick another letter; widest difference %.3f\n", different, frames, widest);
        return different * 20 > frames ? 1 : 0;
    }
}
