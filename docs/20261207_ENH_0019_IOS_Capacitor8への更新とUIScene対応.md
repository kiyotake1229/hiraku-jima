# Capacitor 8 への更新と UIScene 対応（Xcode 27 で起動するようにする）

- 管理番号: #0019
- 種類: ENH（機能改善）
- 対象: iOS アプリ（IOS）
- 作成日: 2026-12-07
- 関連: #0005, #0010, #0011, #0012

## 概要

清武の Mac（macOS 27.2）に Xcode 27.2 が入ったので、iOS 版を初めて手元でビルドして動かした。そのままでは Xcode 27 で使えないことが分かったので、土台の Capacitor を 7 から 8 に上げ、iOS の UIScene というしくみに対応した。

直したあとは、Xcode 27.2 でビルドでき、iPhone 17 のシミュレータ（iOS 27.2）で起動する。Web 版は変えていない。

### 直す前に確かめたこと（Capacitor 7 のまま Xcode 27.2 でビルド）

| 順 | やったこと | 結果 |
|---|---|---|
| 1 | そのままビルド | 失敗。`IPHONEOS_DEPLOYMENT_TARGET` が 14.0 で、Xcode 27 が受け付ける範囲（15.0〜27.2）の外 |
| 2 | `IPHONEOS_DEPLOYMENT_TARGET=15.0` を xcodebuild に渡してビルド | 成功 |
| 3 | できたアプリを iPhone 17 のシミュレータで起動 | 起動してすぐ終了。ログは下のとおり |

```
Application failed to launch: UIScene life cycle is required for apps built with this SDK.
```

Xcode 27（iOS 27 の SDK）でビルドしたアプリは、UIScene に対応していないと起動しない。これまで手順書に「Xcode 27 は使わないでください」と書いていた心配が、実際に起きることを確かめた。

## 対象ファイル

- `ios-app/package.json` / `ios-app/package-lock.json`
- `ios-app/ios/App/Podfile` / `ios-app/ios/App/Podfile.lock`
- `ios-app/ios/App/App.xcodeproj/project.pbxproj`
- `ios-app/ios/App/App/SceneDelegate.swift`（新規）
- `ios-app/ios/App/App/AppDelegate.swift`
- `ios-app/ios/App/App/Info.plist`
- `.github/workflows/ios-build.yml`
- `ios-app/岩崎さんへの引き渡し手順.md` / `ios-app/README.md` / `README.md`

`index.html` などの Web 資産は変えていない。

## 変更内容

### 1. Capacitor を 7 から 8 へ

| パッケージ | 前 | 後 |
|---|---|---|
| `@capacitor/core` / `@capacitor/ios` / `@capacitor/cli` | 7.6.9 | 8.6.3 |
| `@capacitor/haptics` | 7.0.5 | 8.0.2 |
| `@capacitor/local-notifications` | 7.0.7 | 8.3.1 |
| `@capacitor/assets`（アイコン生成） | 3.0.5 | 変更なし |

- 9 系（9.1.0）もあるが、8 系にした。9 は Node.js 24 以降・iOS 16 以降が条件で、雛形も SwiftUI に変わっていて変更が大きい。8 は UIScene に対応しており、Node.js 22 以降・iOS 15 以降で済む
- 触覚（`Haptics.impact`）と通知（`checkPermissions` / `requestPermissions` / `cancel` / `schedule`）の呼び出し方は 8 でも同じなので、`index.html` 側の変更は要らない

### 2. 対応 iOS の下限を 14 から 15 へ

- `project.pbxproj` の `IPHONEOS_DEPLOYMENT_TARGET` 4か所を 15.0 に
- `Podfile` の `platform :ios` を `'15.0'` に

Xcode 27 が 15.0 未満を受け付けないことと、Capacitor 8 の条件が 15.0 以降であることによる。`npx cap migrate` が行うのはこの2点だけなので、手で直した。

### 3. UIScene への対応

Capacitor 8.6.3 の雛形（`@capacitor/cli` の `ios-pods-template`）と同じ形にした。`npx cap migrate` はここを直さないので、手で足す必要がある。

- `SceneDelegate.swift` を新しく置き、`project.pbxproj` で App ターゲットの Sources に登録した。中身は雛形と同じで、ウインドウに `CAPBridgeViewController` を置き、URL やユニバーサルリンクを `SceneDelegateProxy` に渡す
- `AppDelegate.swift` に `application(_:configurationForConnecting:options:)` を足した（`SceneDelegate` を使う設定を返す）。雛形と1文字も違わない
- `Info.plist` に `UIApplicationSceneManifest` を足した（複数ウインドウなし、`UISceneDelegateClassName` は `$(PRODUCT_MODULE_NAME).SceneDelegate`、ストーリーボードは `Main`）

これまで入れた申告（プライバシーマニフェスト・暗号化・写真への保存の説明文・日本語の設定）と、iPhone の縦画面固定はそのまま残してある。

### 4. 自動チェック（GitHub Actions）

`.github/workflows/ios-build.yml` は Xcode 26.6（macos-26）のまま。次の確認を足した。

- `SceneDelegate.swift` があり、App ターゲットの Sources に入っている
- プロジェクトに 15 未満の `IPHONEOS_DEPLOYMENT_TARGET` が残っていない
- できたアプリの `Info.plist` で、`UISceneDelegateClassName` が `App.SceneDelegate`、`MinimumOSVersion` が `15.0`

Xcode 27 でのビルドと起動は、GitHub のランナーでは確かめていない（手元の Mac で確かめた）。

### 5. 手順書と README

- `岩崎さんへの引き渡し手順.md`: 冒頭の「確認できていること・いないこと」を書き直した。構成を Capacitor 8・iOS 15 以降に。2章の必要な環境を「Xcode 26 か 27」「Node.js 22 以降」に変え、「Xcode 27 は使わないでください」を取り消した。7章のつまずきに2行足した
- `README.md` / `ios-app/README.md`: 状態と残作業を書き直した

## 確認したこと

2026-12-07、清武の Mac（macOS 27.2、Xcode 27.2、Node.js 22.18、CocoaPods 1.17.0）で確認。

| 確認 | 結果 |
|---|---|
| `npm run sync`（Web 資産のコピーと pod install） | 成功。プラグイン2つ（haptics 8.0.2・local-notifications 8.3.1）を認識 |
| シミュレータ向けビルド（Debug・署名なし・上書きなし） | BUILD SUCCEEDED |
| 実機向けビルド（Release・署名なし） | BUILD SUCCEEDED。`MinimumOSVersion` 15.0、`UISceneDelegateClassName` は `App.SceneDelegate`、SDK は iphoneos27.2 |
| iPhone 17 のシミュレータ（iOS 27.2）で起動 | 起動する。島の 3D 画面、はじめの「島の形をえらぶ」、資源や道具の表示が出た |
| 通知 | 初回に許可のダイアログが日本語で出た。許可して起動し直すと、ログで `checkPermissions`（granted）→ `cancel` → `schedule`（id 2001）が通った |
| できたアプリの中身 | `PrivacyInfo.xcprivacy`、`public/three.min.js`、フレームワーク（Capacitor・CapacitorHaptics・CapacitorLocalNotifications・Cordova）が入っている |

確かめていないこと:

- **実機（本物の iPhone）での起動と触覚。** シミュレータは振動しない
- 画面を触っての遊び（建てる・塗るなど）。音を出さないため、シミュレータでは起動と通知の許可だけを確かめた。遊びの中身は Web 版と同じファイルなので、Web 版の確認（#0017・#0018）がそのまま当てはまる
- 通知が翌朝9時に実際に届くところ
- Xcode 26.3（macOS Sequoia）でのビルド

## 確認URL

- Web 版（変更なし）: https://kiyotake1229.github.io/hiraku-jima/
- 自動チェック: https://github.com/kiyotake1229/hiraku-jima/actions/workflows/ios-build.yml

## 残っていること

- 実機での確認（触覚・通知が届くこと・写真共有）
- `アプリ開発/CLAUDE.md` の5章・6章は「Xcode は 26 を使う（Capacitor 7 は UIScene に対応していない）」のまま。ほかのアプリは Capacitor 7 なので、その決まりは今も正しい。ひらく島だけが先に対応した形になる。ほかのアプリも同じ手順（この文書の 1〜3）で対応できる

## 作業概要と概算費用

| 作業 | 内容 | 工数 |
|---|---|---|
| 調査 | Xcode 27.2 での現状確認（ビルド・起動・ログ）、Capacitor 8 と 9 の比較、雛形との差分の確認 | 1.0h |
| 実装 | パッケージの更新、下限 iOS の変更、SceneDelegate の追加と登録、Info.plist、自動チェックの追加 | 0.8h |
| 確認 | シミュレータ向け・実機向けのビルド、シミュレータでの起動、通知の予約のログ確認 | 0.7h |
| 文書 | 引き渡し手順書・README の書き直し、この文書 | 0.5h |
| 合計 | | 3.0h |

人日単価は未設定のため、金額は書かない。
