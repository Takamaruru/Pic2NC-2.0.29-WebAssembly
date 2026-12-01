#ifndef PIC2NC_CORE_IMAGEPROCESSING_H
#define PIC2NC_CORE_IMAGEPROCESSING_H

// src/imageprocessing.h のQt非依存版 (WebAssembly / Embind用)．
// QImage -> cv::Mat，QString(ファイル名) -> 画素バッファ，QRect -> int×4 に置き換えている．
// 画像処理のアルゴリズム自体は src/imageprocessing.cpp と同じ．

#include <cstdint>
#include <opencv2/core.hpp>


class ImageProcessing
{
public:
    // Function: ImageProcessing
    // RGBA (8bit×4ch) の画素データからグレースケール画像を作る．
    //
    // Parameters:
    // rgba - 幅×高さ×4 バイトの画素データ (canvasのImageData.dataと同じ並び)
    // width, height - 画像サイズ[px]
    // median_ksize - メディアンフィルタのカーネルサイズ (3以上の奇数で有効)
    // morphology_open - オープニングのカーネルサイズ (2以上で有効)
    // morphology_close - クロージングのカーネルサイズ (2以上で有効)
    ImageProcessing(const uint8_t *rgba, int width, int height,
                    int median_ksize, int morphology_open, int morphology_close);

    bool Empty() const;
    void ImageProcess();

    const cv::Mat &get_original_image_() const { return original_image_; }
    const cv::Mat &get_noise_removed_image_() const { return noise_removed_image_; }
    const cv::Mat &get_output_image_() const { return output_image_; }

    // Function: set_roi_rect_
    // トリミング範囲を元画像の座標[px]で設定する．範囲外は画像内に収まるよう補正する．
    void set_roi_rect_(int x, int y, int width, int height);
    // Function: clear_roi_rect_
    // トリミングを解除する．
    void clear_roi_rect_();

    void set_median_ksize_(int value);
    void set_morphology_open_(int value);
    void set_morphology_close_(int value);

private:
    cv::Mat original_image_;
    cv::Mat noise_removed_image_;
    cv::Mat output_image_;

    bool roi_valid_ = false;
    int roi_x_ = 0, roi_y_ = 0, roi_w_ = 0, roi_h_ = 0;

    int median_ksize_;
    int morphology_open_;
    int morphology_close_;
};

#endif // PIC2NC_CORE_IMAGEPROCESSING_H
