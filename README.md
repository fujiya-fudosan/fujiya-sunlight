# 富士屋不動産 日当たり・日影シミュレーター

株式会社富士屋不動産が住宅購入を検討するお客様への説明に使う、日当たり・日影シミュレーターのプログラムと建物データの保管場所です。

## 構成

| 場所 | 内容 |
|---|---|
| `converter/` | PLATEAUのCityGMLを日影計算用の軽量データに変換するプログラム |
| `converter/wards.json` | 変換する区の一覧（行を足すと対象区を広げられます） |
| `.github/workflows/convert.yml` | GitHub上で変換を自動実行する設定 |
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

本データはPLATEAUのデータを加工して作成したものです。

## 注意事項

本システムは住宅購入検討用の簡易シミュレーションです。実際の日照や、建築基準法上の日影規制への適合を保証するものではありません。建物データは整備時点のもので、その後の新築・解体、樹木、庇・バルコニー、屋上設備などは反映されていません。
