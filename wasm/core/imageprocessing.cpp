#include "imageprocessing.h"

#include <opencv2/imgproc.hpp>


ImageProcessing::ImageProcessing(const uint8_t *rgba, int width, int height,
                                 int median_ksize, int morphology_open, int morphology_close)
{
    median_ksize_ = median_ksize;
    morphology_open_ = morphology_open;
    morphology_close_ = morphology_close;

    if(rgba == nullptr || width <= 0 || height <= 0){
        return;
    }

    //元のQt版はQImage::convertToFormat(Format_Grayscale8)でグレースケール化していた．
    cv::Mat rgba_mat(height, width, CV_8UC4, const_cast<uint8_t*>(rgba));
    cv::cvtColor(rgba_mat, original_image_, cv::COLOR_RGBA2GRAY);

    noise_removed_image_ = original_image_.clone();
    output_image_ = original_image_.clone();
}


bool ImageProcessing::Empty() const
{
    return original_image_.empty();
}


void ImageProcessing::ImageProcess()
{
    if(original_image_.empty()){
        return;
    }
    //まずは入力画像のコピーを作る．
    //以後，noise_removed_imageに対して種々の画像処理を行っていく
    if(!roi_valid_){
        noise_removed_image_ = original_image_.clone();
    } else {
        noise_removed_image_ = original_image_(cv::Rect(roi_x_, roi_y_, roi_w_, roi_h_)).clone();
    }

    if(median_ksize_>=3){
        cv::medianBlur(noise_removed_image_, noise_removed_image_, median_ksize_);
    }

    cv::threshold(noise_removed_image_, noise_removed_image_, 0, 255, cv::THRESH_OTSU);

    //白点の除去：線のかすれを繋ぐ．
    if( morphology_open_ >= 2 ){
        cv::morphologyEx(
                    noise_removed_image_,
                    noise_removed_image_,
                    cv::MORPH_OPEN,
                    cv::getStructuringElement(
                        cv::MORPH_ELLIPSE, cv::Size(morphology_open_, morphology_open_)));
    }

    //黒点の除去：紙の汚れを除去
    if( morphology_close_ >= 2 ){
        cv::morphologyEx(
                    noise_removed_image_,
                    noise_removed_image_,
                    cv::MORPH_CLOSE,
                    cv::getStructuringElement(
                        cv::MORPH_ELLIPSE, cv::Size(morphology_close_, morphology_close_)));
    }

    output_image_ = noise_removed_image_.clone();
}


//src/imageprocessing.cpp の set_roi_rect_(QRect) と同じ補正を行う．
void ImageProcessing::set_roi_rect_(int x, int y, int width, int height)
{
    //QRect::setX/setYは右端・下端を固定したまま左端・上端を動かす
    if(x < 0){ width += x; x = 0; }
    if(y < 0){ height += y; y = 0; }

    if(x + width >= original_image_.cols)
        width = original_image_.cols-1 - x;
    if(y + height >= original_image_.rows)
        height = original_image_.rows-1 - y;

    roi_x_ = x;
    roi_y_ = y;
    roi_w_ = width;
    roi_h_ = height;
    roi_valid_ = (width > 0 && height > 0);
}


void ImageProcessing::clear_roi_rect_()
{
    roi_valid_ = false;
}


void ImageProcessing::set_median_ksize_(int value)
{
    median_ksize_ = value;
}


void ImageProcessing::set_morphology_open_(int value)
{
    morphology_open_ = value;
}


void ImageProcessing::set_morphology_close_(int value)
{
    morphology_close_ = value;
}
