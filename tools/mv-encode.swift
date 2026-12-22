// コマの画像と音を、1本の mp4（H.264 + AAC）にまとめる。tools/mv.js の encode から呼ぶ。
// macOS の AVFoundation だけで作る（ffmpeg は使わない）。
//
// コンパイル:  swiftc -O -swift-version 5 tools/mv-encode.swift -o <作業>/mv-encode
// 使い方:      <作業>/mv-encode <コマの一覧.txt> <音.m4a か -> <出力.mp4> <幅> <高さ> <コマ/秒> <映像のビットレート>
//   コマの一覧.txt は、画像のパスを1行に1つ、映す順に書いたもの。幅と高さが画像と違えば、縮めて入れる。
import Foundation
import AVFoundation
import CoreGraphics
import ImageIO
import CoreVideo

let a = CommandLine.arguments
guard a.count >= 8 else { print("使い方: mv-encode <コマの一覧.txt> <音.m4a|-> <出力.mp4> <幅> <高さ> <コマ/秒> <ビットレート>"); exit(1) }
let list = try String(contentsOfFile: a[1], encoding: .utf8).split(separator: "\n").map(String.init).filter { !$0.isEmpty }
let audioPath = a[2], outURL = URL(fileURLWithPath: a[3])
let W = Int(a[4])!, H = Int(a[5])!, fps = Int32(a[6])!, bitrate = Int(a[7])!
let tmpURL = URL(fileURLWithPath: a[3] + ".video.mp4")
try? FileManager.default.removeItem(at: tmpURL)
try? FileManager.default.removeItem(at: outURL)

// ---- 映像
let writer = try AVAssetWriter(outputURL: tmpURL, fileType: .mp4)
let settings: [String: Any] = [
  AVVideoCodecKey: AVVideoCodecType.h264, AVVideoWidthKey: W, AVVideoHeightKey: H,
  AVVideoColorPropertiesKey: [AVVideoColorPrimariesKey: AVVideoColorPrimaries_ITU_R_709_2, AVVideoTransferFunctionKey: AVVideoTransferFunction_ITU_R_709_2, AVVideoYCbCrMatrixKey: AVVideoYCbCrMatrix_ITU_R_709_2],
  AVVideoCompressionPropertiesKey: [AVVideoAverageBitRateKey: bitrate, AVVideoProfileLevelKey: AVVideoProfileLevelH264HighAutoLevel, AVVideoMaxKeyFrameIntervalKey: 60, AVVideoExpectedSourceFrameRateKey: fps, AVVideoAllowFrameReorderingKey: true],
]
let input = AVAssetWriterInput(mediaType: .video, outputSettings: settings)
input.expectsMediaDataInRealTime = false
let adaptor = AVAssetWriterInputPixelBufferAdaptor(assetWriterInput: input, sourcePixelBufferAttributes: [
  kCVPixelBufferPixelFormatTypeKey as String: kCVPixelFormatType_32BGRA, kCVPixelBufferWidthKey as String: W, kCVPixelBufferHeightKey as String: H])
writer.add(input)
guard writer.startWriting() else { print("書き出しを始められない: \(String(describing: writer.error))"); exit(1) }
writer.startSession(atSourceTime: .zero)
let cs = CGColorSpace(name: CGColorSpace.sRGB)!
for (i, p) in list.enumerated() {
  guard let src = CGImageSourceCreateWithURL(URL(fileURLWithPath: p) as CFURL, nil), let img = CGImageSourceCreateImageAtIndex(src, 0, nil) else { print("読めない: \(p)"); exit(1) }
  while !input.isReadyForMoreMediaData { usleep(2000) }
  var pb: CVPixelBuffer?
  CVPixelBufferPoolCreatePixelBuffer(nil, adaptor.pixelBufferPool!, &pb)
  guard let buf = pb else { print("バッファを作れない"); exit(1) }
  CVPixelBufferLockBaseAddress(buf, [])
  let ctx = CGContext(data: CVPixelBufferGetBaseAddress(buf), width: W, height: H, bitsPerComponent: 8, bytesPerRow: CVPixelBufferGetBytesPerRow(buf), space: cs,
                      bitmapInfo: CGImageAlphaInfo.premultipliedFirst.rawValue | CGBitmapInfo.byteOrder32Little.rawValue)!
  ctx.interpolationQuality = .high
  ctx.draw(img, in: CGRect(x: 0, y: 0, width: W, height: H))
  CVPixelBufferUnlockBaseAddress(buf, [])
  if !adaptor.append(buf, withPresentationTime: CMTime(value: CMTimeValue(i), timescale: fps)) { print("コマを足せない \(i): \(String(describing: writer.error))"); exit(1) }
}
input.markAsFinished()
writer.endSession(atSourceTime: CMTime(value: CMTimeValue(list.count), timescale: fps))
await writer.finishWriting()
guard writer.status == .completed else { print("映像の書き出しに失敗: \(String(describing: writer.error))"); exit(1) }

// ---- 音を合わせる（映像も音も、作り直さずにそのまま入れる）
if audioPath == "-" {
  try FileManager.default.moveItem(at: tmpURL, to: outURL)
} else {
  let comp = AVMutableComposition()
  let v = AVURLAsset(url: tmpURL), au = AVURLAsset(url: URL(fileURLWithPath: audioPath))
  let vt = try await v.loadTracks(withMediaType: .video)[0], at = try await au.loadTracks(withMediaType: .audio)[0]
  let vd = try await v.load(.duration), ad = try await au.load(.duration)
  let cv = comp.addMutableTrack(withMediaType: .video, preferredTrackID: kCMPersistentTrackID_Invalid)!
  try cv.insertTimeRange(CMTimeRange(start: .zero, duration: vd), of: vt, at: .zero)
  let ca = comp.addMutableTrack(withMediaType: .audio, preferredTrackID: kCMPersistentTrackID_Invalid)!
  try ca.insertTimeRange(CMTimeRange(start: .zero, duration: CMTimeMinimum(vd, ad)), of: at, at: .zero)
  guard let ex = AVAssetExportSession(asset: comp, presetName: AVAssetExportPresetPassthrough) else { print("まとめる準備に失敗"); exit(1) }
  ex.shouldOptimizeForNetworkUse = true   // 頭に目次を置く（Web で、読み込みながら再生できる）
  try await ex.export(to: outURL, as: .mp4)
  try? FileManager.default.removeItem(at: tmpURL)
}
let size = (try FileManager.default.attributesOfItem(atPath: outURL.path)[.size] as? Int) ?? 0
print("ok \(outURL.lastPathComponent) \(list.count)コマ \(W)x\(H) \(String(format: "%.1f", Double(size) / 1048576))MB")
