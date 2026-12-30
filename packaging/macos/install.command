#!/bin/sh
set -eu
dir=$(CDPATH= cd -P -- "$(dirname "$0")" && pwd)
if [ "$#" -ne 0 ] && ! { [ "$#" -eq 2 ] && [ "$1" = --register ] && [ "$2" = codex ]; }; then
  echo '用法  ./install.command [--register codex]' >&2
  exit 1
fi
"$dir/geekworm-mail" --install-macos
cmd="$HOME/.local/bin/geekworm-mail"
if [ "$#" -eq 2 ]; then
  "$cmd" --register codex || { echo '安装成功，Codex 注册失败，请用 --status 核对。' >&2; exit 3; }
fi
printf '安装完成。可运行 "%s" --status 查看状态。\n' "$cmd"
case ":$PATH:" in
  *":$HOME/.local/bin:"*) ;;
  *) echo '若要直接使用 geekworm-mail，请在 shell 配置中加入 export PATH="$HOME/.local/bin:$PATH"' ;;
esac
