"""Regenerate in place: python test/fixtures/generate.py (LLVM tools on PATH)."""

from pathlib import Path
from shutil import rmtree, which
import subprocess


ROOT = Path(__file__).resolve().parent
LONG = "second_member_with_a_gnu_long_name.o"


def build(work):
    def run(tool, *args):
        executable = which(tool) or which(tool + ".exe")
        if not executable:
            raise SystemExit(f"{tool} not found on PATH")
        subprocess.run([executable, *args], cwd=work, check=True)

    def compile_object(source, target):
        run("clang", "--target=x86_64-unknown-linux-gnu", "-fPIC",
            "-fno-ident", "-c", ROOT / source, "-o", target)

    compile_object("library.c", "library.o")
    for output, flags in [("versioned.so", []), ("stripped.so", ["--strip-all"])]:
        run("ld.lld", "-shared", "--build-id=none",
            "--version-script=" + str(ROOT / "versions.map"), *flags,
            "library.o", "-o", output)

    compile_object("first.c", "first.o")
    compile_object("second.c", LONG)
    run("llvm-ar", "--format=gnu", "rcsD", "members.a", "first.o", LONG)
    # Do not ship external objects: inspect(buffer) must not follow thin references.
    run("llvm-ar", "--format=gnu", "rcsDT", "thin.a", "first.o", LONG)
    for filename in ["versioned.so", "stripped.so", "members.a", "thin.a"]:
        (work / filename).replace(ROOT / filename)


if __name__ == "__main__":
    work = ROOT / ".fixture-build"
    work.mkdir()
    try:
        build(work)
    finally:
        rmtree(work)
