// 自動生成。直接編集せず、tools/build-default.mjs で作り直してください。
export default {
  "version": 1,
  "locale": "ja",
  "card": {
    "recipient": "",
    "sender": "Pina",
    "title": "Merry Christmas",
    "message": "今年もお世話になりました",
    "musicId": "jingle-bells-musicbox"
  },
  "copy": {
    "ja": {
      "localeName": "日本語",
      "pageTitle": "{sender}さんからのクリスマスカード",
      "loadingLabel": "カードを準備しています",
      "introName": "{recipient}",
      "introNameEmpty": "For You",
      "introLine": "Season's Greetings 🎄",
      "giftLabel": "A Gift to",
      "giftName": "{recipient}",
      "giftNameEmpty": "You",
      "signature": "{sender}",
      "starHint": "Tap this star ✨",
      "giftHint": "Tap this box 🎁",
      "giftPointer": "👆",
      "starAction": "星を飾ってツリーを点灯する",
      "giftAction": "緑色のプレゼントを開ける",
      "language": "言語を選ぶ",
      "audioOn": "音楽を再生する",
      "audioOff": "音楽を消す",
      "audioUnavailable": "音声を再生できないため、映像のみで続けます。",
      "createPrompt": "🎄 あなたの名前で送りましょう",
      "recipientLabel": "受取人のお名前",
      "recipientPlaceholder": "例：山田 花子 様（空欄でも送れます）",
      "senderLabel": "贈り主のお名前",
      "senderPlaceholder": "👉 お名前を入力してください",
      "createButton": "👉 作る",
      "editorHeading": "あなたのカード",
      "titleLabel": "見出し",
      "messageLabel": "メッセージ",
      "musicLabel": "音楽",
      "preview": "プレビュー",
      "back": "戻る",
      "share": "共有する",
      "copyLink": "リンクをコピー",
      "copied": "リンクをコピーしました。",
      "manualCopy": "リンクを選択してコピーしてください。",
      "shareTitle": "{sender}さんからのカード",
      "logNotice": "「共有する」または「リンクをコピー」を押すと、カードの表示と安全管理のため、お名前・メッセージなどカードの内容と日時を、サイトの運営者（Pina）が保存します。",
      "logging": "リンクを作っています…",
      "logFailed": "記録できなかったため、リンクを作れませんでした。通信状態を確認して、もう一度お試しください。",
      "required": "{field}を入力してください。",
      "tooLong": "{field}は{max}文字以内にしてください。",
      "lineLimit": "{field}は{max}行以内にしてください。",
      "loadFailed": "通信できず、カードを読み込めませんでした。少し待ってから、再読み込みしてください。",
      "invalidLink": "カードの情報を読み取れないため、標準のカードを表示します。"
    }
  },
  "audio": {
    "enabled": true,
    "startOn": "starGlow",
    "volume": 0.45,
    "loop": true,
    "fadeInMs": 150,
    "fadeOutMs": 450,
    "tracks": [
      {
        "id": "jingle-bells-musicbox",
        "label": {
          "ja": "ジングルベル（オルゴール）"
        },
        "src": "./audio/jingle-bells-musicbox.m4a",
        "startSec": 0
      },
      {
        "id": "silent",
        "label": {
          "ja": "音楽なし"
        },
        "src": null,
        "startSec": 0
      }
    ],
    "effects": {
      "starTap": null,
      "lights": {
        "src": "./audio/lights.m4a",
        "volume": 0.4
      },
      "starCrown": {
        "src": "./audio/crown.m4a",
        "volume": 0.4
      },
      "giftTap": null,
      "signature": null,
      "firework": null
    }
  },
  "timingMs": {
    "scene": {
      "intro": 1600,
      "closeUp": 5000
    },
    "starTap": {
      "lift": 500,
      "arrive": 4100,
      "crown": 4700,
      "santa": 5900,
      "santaGone": 11300,
      "pushToGift": 11400,
      "giftReady": 13600
    },
    "giftTap": {
      "firstLaunch": 1200,
      "firstBurst": 2100,
      "beamOff": 2650,
      "frameSet": 3250,
      "signature": 3800,
      "greeting": 4000,
      "panel": 5650,
      "panelReady": 6250
    },
    "droneShow": {
      "hold": 3400,
      "morph": 1500
    }
  },
  "style": {
    "displayFont": "'Hiragino Mincho ProN', 'Yu Mincho', serif",
    "bodyFont": "'Hiragino Sans', 'Yu Gothic', sans-serif",
    "ledFont": "'Hiragino Maru Gothic ProN', 'Hiragino Sans', 'Yu Gothic', 'Noto Sans JP', sans-serif",
    "ledTitle": "#FFC24A",
    "ledMessage": "#F6F3FF",
    "ledName": "#8FE3FF",
    "gold": "#FFD369",
    "text": "#FFFFFF",
    "panel": "#070F1F",
    "button": "#10733B"
  },
  "limits": {
    "recipient": {
      "maxChars": 24,
      "maxLines": 1
    },
    "sender": {
      "maxChars": 24,
      "maxLines": 1
    },
    "title": {
      "maxChars": 32,
      "maxLines": 2
    },
    "message": {
      "maxChars": 96,
      "maxLines": 3
    }
  },
  "log": {
    "url": "https://script.google.com/macros/s/AKfycbxyZgKy9Xof0LU_nA81dZIBWPN9ILTwnldz7hLstRpTIjPzWbqpSdVEYeBvELYF_9qz/exec"
  },
  "sharing": {
    "enabled": true,
    "allowTextEdit": true,
    "allowMusicChoice": true
  }
};
