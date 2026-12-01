#ifndef PIC2NC_CORE_NCDATA_H
#define PIC2NC_CORE_NCDATA_H

// src/ncdata.h のQt非依存版 (WebAssembly / Embind用)．
// 置き換え:
//   QImage -> cv::Mat(CV_8UC1)，QString -> std::string，QList -> std::vector
//   signal ProgressBarValueChanged -> std::function コールバック
//   QApplication::processEvents -> 削除 (ブラウザではWeb Workerで実行する)
//   OutputFile() (QFile/QMessageBox) -> 削除 (保存はJS側で行う)
//   DrawNcView(QGraphicsScene) -> 削除 (get_cutting_point_output_() の座標をJS側で描画する)
// アルゴリズム自体は src/ncdata.cpp と同じ．

#include <functional>
#include <string>
#include <vector>

#include <opencv2/core.hpp>
#include <opencv2/imgproc.hpp>  //Subdiv2D (ドロネー三角形分割)

#include "../../src/cuttingpoint.h"


// NcDataに渡すパラメータ．src/ncdata.h のコンストラクタ引数と同じ (output_file_nameのみ不要)．
struct NcParams
{
    std::string file_type = ".nc";  // ".nc" / ".ncd" / ".dxf" / ".stl"
    double work_width = 40;         // 加工領域の幅[mm]
    double work_height = 40;        // 加工領域の高さ[mm]
    double retract_height = 2;      // リトラクト高さ[mm]
    double cutting_depth = 0;       // 切削深さ[mm]
    int    spindle_speed = 3000;    // スピンドル回転数[rpm]
    int    feed_rate = 360;         // 送り速度[mm/min]
    double offset_x = 0;            // X軸オフセット[mm]
    double offset_y = 0;            // Y軸オフセット[mm]
    double offset_z = 0;            // Z軸オフセット[mm]
    int    num_of_ignore = 3;       // この点数以下の孤立した経路を無視する
    double tolerance = 2;           // トレランス
    bool   enable_offset_pocket_milling = false; // ポケット加工
    bool   enable_cutter_compensation = false;   // 工具径補正
    double cutter_r = 0;            // 工具半径[mm]
    double pickfeed = 0.15;         // ピックフィード[mm]
    double stl_height = 1.5;        // STLモデルの高さ[mm]
};


class NcData
{
public:
    using ProgressCallback = std::function<void(int)>;

    // Function: NcData
    // Parameters:
    // image - 二値画像 (ImageProcessing::get_output_image_())．内部でコピーする．
    // params - 生成パラメータ
    NcData(const cv::Mat &image, const NcParams &params);

    // Function: GenerateNcData
    // NCデータを生成する．進捗(0-100)はon_progressで通知する．
    void GenerateNcData(ProgressCallback on_progress = nullptr);

    double GetG0Length();
    double GetG1Length();
    const std::string &GetOutputString() const { return output_ascii_data_; }
    int get_cutting_point_length_() const { return int(cutting_point_output_.size()); }

    // Function: get_cutting_point_output_
    // 出力する切削点 (画像座標[px]とG0/G1)．DrawNcViewの代わりにJS側で描画する．
    const std::vector<CuttingPoint> &get_cutting_point_output_() const { return cutting_point_output_; }
    int get_image_width_() const { return image_.cols; }
    int get_image_height_() const { return image_.rows; }

private:
    void set_progress_bar_value_(int value);

    void SearchCuttingPoint();
    bool OffsetPocketMilling();
    void RouteOptimization2Opt();
    void MakeCuttingCode();
    void RemoveIsolatedCuttingPoint();
    void RemoveLinearCuttingPoint();
    void GenerateNcString();
    void GenerateDxfString();
    void GenerateStlString();

    bool intersect(cv::Point2d A, cv::Point2d B, cv::Point2d C, cv::Point2d D);
    double CalcDistance(CuttingPoint p1, CuttingPoint p2);
    int    CalcDistanceLite(CuttingPoint p1, CuttingPoint p2);
    void   SearchCuttingPointNeighbor(int x, int y);
    void   SetCuttingPoint(int x, int y);
    bool   Closing(int pixel);
    bool   IsEdge4(int x, int y);
    bool   IsEdge8(int x, int y);
    cv::Point2d GetIntersection(cv::Point2d A, cv::Point2d B, cv::Point2d C, cv::Point2d D);
    int GetTriangleRotationDirection(cv::Point2d vertex0, cv::Point2d vertex1, cv::Point2d vertex2);

    // 画素アクセス (元コードの ((uchar *)image_.bits())[x + y*bytesPerLine] に相当)
    unsigned char &px(int x, int y) { return image_.ptr<unsigned char>(y)[x]; }

    void Append(const char *s) { output_ascii_data_ += s; }
    void AppendF(const char *fmt, ...);

private:
    std::vector<CuttingPoint> cutting_point_all_;
    std::vector<CuttingPoint> cutting_point_output_;

    double retract_threshold_ = 3;
    int    progress_bar_value_ = 0;
    ProgressCallback on_progress_;

    std::string file_type_;
    std::string output_ascii_data_;

    cv::Mat image_;

    double work_width_;
    double work_height_;
    double retract_height_;
    double cutting_depth_;
    int    spindle_speed_;
    int    feed_rate_;
    double offset_x_;
    double offset_y_;
    double offset_z_;
    double scale_;
    int    num_of_ignore_;
    double tolerance_;
    bool   enable_offset_pocket_milling_;
    bool   enable_cutter_compensation_;
    double cutter_r_;
    double pickfeed_;
    double stl_height_;
};

#endif // PIC2NC_CORE_NCDATA_H
