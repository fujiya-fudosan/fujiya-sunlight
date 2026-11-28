# 富士屋不動産 日当たり・日影シミュレーター

株式会社富士屋不動産が住宅購入を検討するお客様への説明に使う、日当たり・日影シミュレーターのプログラムと建物データの保管場所です。

## アプリ

https://fujiya-fudosan.github.io/fujiya-sunlight/

### URLパラメータ（既存の顧客専用マップなどから起動）

| 名前 | 内容 | 例 |
|---|---|---|
| `lat` / `lng` | 緯度・経度（両方必要） | `35.756493` / `139.708878` |
| `name` | 物件名（表示用） | `仲宿の物件` |
| `id` | 物件ID | `A-001` |
| `address` | 住所（緯度・経度がないときは住所で検索） | `板橋区仲宿48-10` |
| `date` | 日付 | `2026-12-22` |
| `time` | 時刻（JST） | `12:00` |
| `height` | 測定高さ（m、0〜100） | `1.5` |

例：`https://fujiya-fudosan.github.io/fujiya-sunlight/?lat=35.756493&lng=139.708878&name=仲宿の物件&date=2026-12-22&time=12:00&height=1.5`

値は画面に出す前に検証し、範囲外や形式の違う値は無視します。物件名などは文字としてのみ表示します。

## 構成

| 場所 | 内容 |
|---|---|
| `app/` | アプリ本体（画面・太陽位置・日影計算）。`app/test.mjs` は計算の自動検証 |
| `converter/` | PLATEAUのCityGMLを日影計算用の軽量データに変換するプログラム |
| `converter/wards.json` | 変換する区の一覧（行を足すと対象区を広げられます） |
| `.github/workflows/convert.yml` | GitHub上で変換を自動実行する設定 |
| `.github/workflows/deploy-app.yml` | `app/` を変更すると、自動検証に合格した場合だけ公開する設定 |
| `data` ブランチ | 変換後のデータ（自動生成。手で編集しない） |

## 変換後のデータ

- `index.json`：出典、整備年度、区画の一覧
- `bldg/<9桁の区画コード>.json`：約500m四方（2分の1地域メッシュ）ごとの建物
  - 外周形状、地盤の標高、LOD1上端の標高、実測高さ、地上階数、用途、調査年、作成日、LOD2の有無

## データを作り直すとき

GitHubの「Actions」→「PLATEAU建物データの変換」→「Run workflow」を押します。`converter/` を変更したときも自動で実行されます。

## 出典

- 国土交通省 Project PLATEAU 3D都市モデル（G空間情報センター）
  - 板橋区（2025年度） https://www.geospatial.jp/ckan/dataset/plateau-13119-itabashi-ku-2025
  - 北区（2025年度） https://www.geospatial.jp/ckan/dataset/plateau-13117-kita-ku-2025
  - 豊島区（2025年度） https://www.geospatial.jp/ckan/dataset/plateau-13116-toshima-ku-2025
- 国土地理院 地理院タイル・標高・住所検索

## 使用ライブラリ

- MapLibre GL JS 4.7.1（地図表示、BSD-3-Clause）
- 太陽位置：NOAA（米国海洋大気庁）の太陽位置計算式を `app/sun.js` に実装。国立天文台の暦要項（二十四節気・東京の日出入）と照合済み

本データはPLATEAUのデータを加工して作成したものです。

## 注意事項

本システムは住宅購入検討用の簡易シミュレーションです。実際の日照や、建築基準法上の日影規制への適合を保証するものではありません。建物データは整備時点のもので、その後の新築・解体、樹木、庇・バルコニー、屋上設備などは反映されていません。
