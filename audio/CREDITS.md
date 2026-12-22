# 音の出どころとライセンス

「ひらく島」で鳴る効果音と BGM の素材。どれも再配布と改変が認められているものを使っている。
入れ替えるときは、ここも直すこと。くわしい経緯は docs #0021。

## BGM（`bgm/*.m4a`）

作曲・制作: **PeriTune**（https://peritune.com/ ）
ライセンス: **CC BY 4.0**（https://creativecommons.org/licenses/by/4.0/deed.ja ）
PeriTune の「ご利用について」（https://peritune.com/about/ ）に、2026年2月までに公開された曲は CC BY 4.0 のまま使えるとある（2026-12-07 に確認）。下の6曲はどれも 2026年2月までの公開。

変更した点: 配布されている MP3（192〜256kbps）を、音量を下げて（曲ぜんたいの平均を -27dBFS に）AAC 96kbps の m4a に変換した。曲の中身は切っていない。

| ファイル | 世界 | 曲名 | 公開日 | 曲のページ |
|---|---|---|---|---|
| `island.m4a` | のどかな島 | Sea_Breeze | 2022-06-25 | https://peritune.com/blog/2022/06/25/sea_breeze/ |
| `magic.m4a` | 魔法の国 | Afternoon_Garden | 2022-07-16 | https://peritune.com/blog/2022/07/16/afternoon_garden/ |
| `wa.m4a` | 和風の城下町 | Awayuki | 2023-01-07 | https://peritune.com/blog/2023/01/07/awayuki/ |
| `future.m4a` | 未来都市 | Sparkle | 2015-08-14 | https://peritune.com/blog/2015/08/14/sparkle/ |
| `sea.m4a` | 海底都市 | Quiet_Ocean | 2023-08-09 | https://peritune.com/blog/2023/08/09/quiet_ocean/ |
| `sky.m4a` | 空中都市 | Morning Snowfields | 2026-01-02 | https://peritune.com/blog/2026/01/02/morning_snowfields/ |

表示: アプリの設定画面に「音楽: PeriTune（CC BY 4.0・音量を調整）」と出している。App Store の説明文にも同じ1行を入れる。

紹介MV（`mv/*.mp4`、docs #0027）: `island.m4a`（Sea_Breeze）の 27.4秒めから 49秒ぶんを使っている。変更した点は、一部を切り出したこと、音量を上げもどしたこと（4.16倍）、頭と終わりのフェード、効果音（下の Kenney の素材）を重ねたこと。動画の最後と、紹介ページの動画の横に「音楽: PeriTune「Sea Breeze」CC BY 4.0（一部を使用・音量を調整）」と出している。

## 効果音（`se/*.wav`）

制作: **Kenney**（https://kenney.nl/ ）
ライセンス: **CC0 1.0**（https://creativecommons.org/publicdomain/zero/1.0/deed.ja ）。表示は義務ではないが、設定画面に「効果音: Kenney（CC0）」と出している。
入手先: OpenGameArt の Kenney 本人のページ（2026-12-07 に取得）
- Interface Sounds: https://opengameart.org/content/interface-sounds
- 50 RPG sound effects: https://opengameart.org/content/50-rpg-sound-effects

変更した点: ogg を、前後の無音を切り、22.05kHz・モノラル・16bit の wav にした。音量は最大 0.8 にそろえた。

| ファイル | 場面 | 元のファイル | 素材集 |
|---|---|---|---|
| `tick1.wav` `tick2.wav` `tick3.wav` | えらぶ | click_001 / tick_001 / tick_002 | Interface Sounds |
| `place1.wav` `place2.wav` `place3.wav` | 建てる | bookPlace1 / 2 / 3 | RPG sounds |
| `coin1.wav` `coin2.wav` | コインを受け取る | handleCoins / handleCoins2 | RPG sounds |
| `chop1.wav` | 木を切る | chop | RPG sounds |
| `rock1.wav` `rock2.wav` | 岩をくだく（2つを重ねる） | metalLatch / footstep08 | RPG sounds |
| `land1.wav` `land2.wav` | 土地をひらく | bookFlip1 / bookFlip3 | RPG sounds |
| `remove1.wav` `remove2.wav` | 取りこわす（2つを続ける） | bookClose / cloth2 | RPG sounds |
| `no1.wav` | できない | error_004 | Interface Sounds |
| `chime1.wav` | 発展・達成（高さを変えて5回たたく） | glass_001 | Interface Sounds |
