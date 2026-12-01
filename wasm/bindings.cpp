// Embind: C++のクラスをJavaScriptから呼べるようにする定義．
// JS側の名前と型は build.sh が生成する react-app/src/wasm/pic2nc.d.ts を参照．

#include <cstdint>
#include <vector>

#include <emscripten/bind.h>
#include <emscripten/val.h>

#include "core/imageprocessing.h"
#include "core/ncdata.h"

using namespace emscripten;

namespace {

// グレースケール画像を {width, height, data: Uint8Array} で返す (データはコピー)
val MatToJs(const cv::Mat &mat)
{
    cv::Mat m = mat.isContinuous() ? mat : mat.clone();
    val obj = val::object();
    obj.set("width", m.cols);
    obj.set("height", m.rows);
    obj.set("data", val::global("Uint8Array").new_(typed_memory_view(m.total(), m.data)));
    return obj;
}

ImageProcessing *CreateImageProcessing(val rgba, int width, int height,
                                       int median_ksize, int morphology_open, int morphology_close)
{
    std::vector<uint8_t> buf = convertJSArrayToNumberVector<uint8_t>(rgba);
    if(width <= 0 || height <= 0 || buf.size() < size_t(width) * size_t(height) * 4){
        return new ImageProcessing(nullptr, 0, 0, median_ksize, morphology_open, morphology_close);
    }
    return new ImageProcessing(buf.data(), width, height, median_ksize, morphology_open, morphology_close);
}

NcData *CreateNcData(const ImageProcessing &image, const NcParams &params)
{
    return new NcData(image.get_output_image_(), params);
}

void Generate(NcData &self, val on_progress)
{
    if(on_progress.isUndefined() || on_progress.isNull()){
        self.GenerateNcData();
    } else {
        self.GenerateNcData([on_progress](int value){ on_progress(value); });
    }
}

// 工具経路を Int32Array [x0, y0, code0, x1, y1, code1, ...] で返す．
// x, y は二値画像上の座標[px]，code は 0:G0(早送り) / 1:G1(切削)．
val GetToolPath(const NcData &self)
{
    const auto &points = self.get_cutting_point_output_();
    std::vector<int32_t> flat;
    flat.reserve(points.size() * 3);
    for(auto p : points){   //CuttingPointのgetterが非constなのでコピーする
        flat.push_back(p.get_x_());
        flat.push_back(p.get_y_());
        flat.push_back(p.get_cutting_code_());
    }
    return val::global("Int32Array").new_(typed_memory_view(flat.size(), flat.data()));
}

} // namespace


EMSCRIPTEN_BINDINGS(pic2nc)
{
    value_object<NcParams>("NcParams")
        .field("fileType", &NcParams::file_type)
        .field("workWidth", &NcParams::work_width)
        .field("workHeight", &NcParams::work_height)
        .field("retractHeight", &NcParams::retract_height)
        .field("cuttingDepth", &NcParams::cutting_depth)
        .field("spindleSpeed", &NcParams::spindle_speed)
        .field("feedRate", &NcParams::feed_rate)
        .field("offsetX", &NcParams::offset_x)
        .field("offsetY", &NcParams::offset_y)
        .field("offsetZ", &NcParams::offset_z)
        .field("numOfIgnore", &NcParams::num_of_ignore)
        .field("tolerance", &NcParams::tolerance)
        .field("enablePocketMilling", &NcParams::enable_offset_pocket_milling)
        .field("enableCutterCompensation", &NcParams::enable_cutter_compensation)
        .field("cutterR", &NcParams::cutter_r)
        .field("pickfeed", &NcParams::pickfeed)
        .field("stlHeight", &NcParams::stl_height);

    class_<ImageProcessing>("ImageProcessing")
        .constructor(&CreateImageProcessing, allow_raw_pointers())
        .function("empty", &ImageProcessing::Empty)
        .function("process", &ImageProcessing::ImageProcess)
        .function("setMedianKsize", &ImageProcessing::set_median_ksize_)
        .function("setMorphologyOpen", &ImageProcessing::set_morphology_open_)
        .function("setMorphologyClose", &ImageProcessing::set_morphology_close_)
        .function("setRoi", &ImageProcessing::set_roi_rect_)
        .function("clearRoi", &ImageProcessing::clear_roi_rect_)
        .function("getOriginalImage", optional_override([](const ImageProcessing &self){ return MatToJs(self.get_original_image_()); }))
        .function("getNoiseRemovedImage", optional_override([](const ImageProcessing &self){ return MatToJs(self.get_noise_removed_image_()); }))
        .function("getOutputImage", optional_override([](const ImageProcessing &self){ return MatToJs(self.get_output_image_()); }));

    class_<NcData>("NcData")
        .constructor(&CreateNcData, allow_raw_pointers())
        .function("generate", &Generate)
        .function("getOutputString", optional_override([](const NcData &self){ return self.GetOutputString(); }))
        .function("getG0Length", &NcData::GetG0Length)
        .function("getG1Length", &NcData::GetG1Length)
        .function("getBlockCount", &NcData::get_cutting_point_length_)
        .function("getImageWidth", &NcData::get_image_width_)
        .function("getImageHeight", &NcData::get_image_height_)
        .function("getToolPath", &GetToolPath);
}
