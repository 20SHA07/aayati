cd /c/Users/shaha/Quran-app-build/apps/web
while read n e; do
  [ -s "C:/Users/shaha/AppData/Local/Temp/claude/673df84710009cbf/43bf072d-dde2-443f-8148-19ca4ab5ffc5/scratchpad/hf/vow/out-$n.json" ] && continue
  node scripts/benchmark-recitation-worker.cjs --wav "C:/Users/shaha/AppData/Local/Temp/claude/673df84710009cbf/43bf072d-dde2-443f-8148-19ca4ab5ffc5/scratchpad/hf/vow/$n.wav" --expected "$e" --label "$n" --output "C:/Users/shaha/AppData/Local/Temp/claude/673df84710009cbf/43bf072d-dde2-443f-8148-19ca4ab5ffc5/scratchpad/hf/vow/out-$n.json" > /dev/null 2>&1
done < "C:/Users/shaha/AppData/Local/Temp/claude/673df84710009cbf/43bf072d-dde2-443f-8148-19ca4ab5ffc5/scratchpad/hf/vow/jobs.txt"
echo done > "C:/Users/shaha/AppData/Local/Temp/claude/673df84710009cbf/43bf072d-dde2-443f-8148-19ca4ab5ffc5/scratchpad/hf/vow/run.done"
