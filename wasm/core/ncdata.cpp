#include "ncdata.h"

#include <algorithm>
#include <cmath>
#include <cstdarg>
#include <cstdio>


NcData::NcData(const cv::Mat &image, const NcParams &params)
{
    //コピーして保持しておくことで，呼び出し元の画像を書き換えないようにする
    if(image.type() == CV_8UC1){
        image_ = image.clone();
    } else if(!image.empty()) {
        cv::cvtColor(image, image_, cv::COLOR_BGR2GRAY);
    }

    file_type_ = params.file_type;
    work_width_ = params.work_width;
    work_height_= params.work_height;
    retract_height_ = params.retract_height;
    cutting_depth_ = params.cutting_depth;
    spindle_speed_ = params.spindle_speed;
    feed_rate_ = params.feed_rate;
    offset_x_ = params.offset_x;
    offset_y_ = params.offset_y;
    offset_z_ = params.offset_z;
    num_of_ignore_ = params.num_of_ignore;
    tolerance_ = params.tolerance;
    enable_offset_pocket_milling_ = params.enable_offset_pocket_milling;
    enable_cutter_compensation_ = params.enable_cutter_compensation;
    cutter_r_ = params.cutter_r;
    pickfeed_ = params.pickfeed;
    stl_height_ = params.stl_height;

    //NCデータのスケール,原点位置を設定
    scale_ = 1.0;
    if(!image_.empty()){
        double scale_x = work_width_ / image_.cols;
        double scale_y = work_height_ / image_.rows;
        scale_ = (scale_x > scale_y) ? scale_y : scale_x;
    }
}


void NcData::AppendF(const char *fmt, ...)
{
    char buf[256];
    va_list args;
    va_start(args, fmt);
    int n = std::vsnprintf(buf, sizeof(buf), fmt, args);
    va_end(args);
    if(n > 0){
        output_ascii_data_.append(buf, std::min<size_t>(size_t(n), sizeof(buf)-1));
    }
}


void NcData::GenerateNcData(ProgressCallback on_progress)
{
    on_progress_ = std::move(on_progress);
    output_ascii_data_.clear();
    cutting_point_all_.clear();
    cutting_point_output_.clear();

    if(image_.empty()){
        set_progress_bar_value_(100);
        return;
    }

    if(enable_offset_pocket_milling_ && file_type_ != ".stl"){
        OffsetPocketMilling();
    } else {
        SearchCuttingPoint();
    }
    set_progress_bar_value_(20);

    //切削点が1つも無い (真っ白な画像など) 場合は何も出力しない
    //(元のQt版では空リストへのアクセスで未定義動作になっていた)
    if(cutting_point_all_.empty()){
        set_progress_bar_value_(100);
        return;
    }

    RouteOptimization2Opt();
    set_progress_bar_value_(40);

    MakeCuttingCode();

    RemoveIsolatedCuttingPoint();
    set_progress_bar_value_(60);
    if(cutting_point_all_.empty()){
        set_progress_bar_value_(100);
        return;
    }

    RouteOptimization2Opt();
    set_progress_bar_value_(70);

    MakeCuttingCode();

    RemoveLinearCuttingPoint();
    set_progress_bar_value_(80);

    if(file_type_ == ".nc" || file_type_ == ".ncd"){
        GenerateNcString();
    }
    if(file_type_ == ".dxf"){
        GenerateDxfString();
    }
    if(file_type_ ==".stl"){
        GenerateStlString();
    }
    set_progress_bar_value_(100);
}


// 輪郭追跡法のように切削点を探してみている．
// 切削点：0
// 探索済点：128
void NcData::SearchCuttingPoint()
{
    for(int ix=0; ix<image_.cols; ix++){
        for(int iy=0; iy<image_.rows; iy++){
            if( IsEdge4(ix, iy) ){
                SetCuttingPoint(ix, iy);
                SearchCuttingPointNeighbor( ix, iy );
            }
        }
    }
}


bool NcData::OffsetPocketMilling()
{
    int progress = 0;

    int cutter_r_pixel = cutter_r_ / scale_/2.;
    int pickfeed_pixel = pickfeed_ / scale_ / 2.;  //1回で4近傍と8近傍の2回を実行するから，1/2倍にしている

    //工具径補正
    if( enable_cutter_compensation_ && cutter_r_ > 0 ){
        Closing( cutter_r_pixel );
    }

    SearchCuttingPoint();   //収縮処理を実行する前に，輪郭を検出しておく
    while( Closing( pickfeed_pixel ) ){  //pixel回の収縮処理を行う．黒色がなくなるまで繰り返す
        SearchCuttingPoint();
        progress++;
        set_progress_bar_value_(std::min(progress, 19));
    }
    return true;
}


void NcData::SearchCuttingPointNeighbor(int x, int y)
{
    //8近傍もまた，切削点である可能性が高い．
    //順序最適計算の高速化のため，8近傍を探索して，ある程度順序を整列しておいて，高速化する．
    const int w = image_.cols;
    const int h = image_.rows;

    bool neighbor_is_cutting_point = true;
    while(neighbor_is_cutting_point){
        neighbor_is_cutting_point = false;
        // 右
        if( x < w-1 ){
            x++;
            if( IsEdge4(x, y) ){ SetCuttingPoint(x, y); neighbor_is_cutting_point = true; continue; }
        }
        // 右下
        if( y < h-1 ){
            y++;
            if( IsEdge4(x, y) ){ SetCuttingPoint(x, y); neighbor_is_cutting_point = true; continue; }
        }
        // 下
        if( x > 0 ) {
            x--;
            if( IsEdge4(x, y) ){ SetCuttingPoint(x, y); neighbor_is_cutting_point = true; continue; }
        }
        // 左下
        if( x > 0 ) {
            x--;
            if( IsEdge4(x, y) ){ SetCuttingPoint(x, y); neighbor_is_cutting_point = true; continue; }
        }
        // 左
        if( y > 0 ) {
            y--;
            if( IsEdge4(x, y) ){ SetCuttingPoint(x, y); neighbor_is_cutting_point = true; continue; }
        }
        // 左上
        if( y > 0 ) {
            y--;
            if( IsEdge4(x, y) ){ SetCuttingPoint(x, y); neighbor_is_cutting_point = true; continue; }
        }
        // 上
        if( x < w-1 ) {
            x++;
            if( IsEdge4(x, y) ){ SetCuttingPoint(x, y); neighbor_is_cutting_point = true; continue; }
        }
        // 右上
        if( x < w-1 ) {
            x++;
            if( IsEdge4(x, y) ){ SetCuttingPoint(x, y); neighbor_is_cutting_point = true; continue; }
        }
    }
}


void NcData::SetCuttingPoint(int x, int y)
{
    cutting_point_all_.push_back(CuttingPoint(x,y));

    //探索済の点は，255と0以外の数値に設定しておく．これが探索済: 足跡となる．
    px(x, y) = 128;
}


//4近傍と8近傍を交互に繰り返すことで，4方向ではなく8方向に収縮させている
bool NcData::Closing(int pixel)
{
    if(pixel<=0){
        pixel = 1;
    }

    const int w = image_.cols;
    const int h = image_.rows;
    bool still_black = false;

    auto clear_marked = [&](){
        //128と記した場所を白色に変えて除去する
        for(int ix=0; ix<w; ix++){
            for(int iy=0; iy<h; iy++){
                if(px(ix, iy) == 128) px(ix, iy) = 255;
            }
        }
    };

    for(int i=0; i<pixel; i++){
        clear_marked();

        //4近傍をclosingする
        for(int ix=0; ix<w; ix++){
            for(int iy=0; iy<h; iy++){
                if( IsEdge4(ix, iy) ){
                    px(ix, iy) = 128;
                    still_black = true;
                }
            }
        }

        clear_marked();

        //8近傍をclosingする
        for(int ix=0; ix<w; ix++){
            for(int iy=0; iy<h; iy++){
                if( IsEdge8(ix, iy) ){
                    px(ix, iy) = 128;
                    still_black = true;
                }
            }
        }

        clear_marked();

        if(!still_black){
            break;
        }
    }

    return still_black;
}


//4近傍を調べて，エッジかどうかを返す関数
bool NcData::IsEdge4(int x, int y)
{
    if( px(x, y) != 0 ){
        return false;
    }
    //画像の端部の場合は，黒色ならばエッジと判定する
    if(x==0 || y==0 || x==image_.cols-1 || y==image_.rows-1){
        return true;
    }
    //端部以外のすべてのピクセルの場合，4近傍が255ならエッジと判定する
    return px(x+1, y) == 255 ||   //右
           px(x, y-1) == 255 ||   //上
           px(x-1, y) == 255 ||   //左
           px(x, y+1) == 255;     //下
}


bool NcData::IsEdge8(int x, int y)
{
    if( px(x, y) != 0 ){
        return false;
    }
    if(x==0 || y==0 || x==image_.cols-1 || y==image_.rows-1){
        return true;
    }
    return px(x+1, y  ) == 255 ||   //右
           px(x  , y-1) == 255 ||   //上
           px(x-1, y  ) == 255 ||   //左
           px(x  , y+1) == 255 ||   //下
           px(x+1, y+1) == 255 ||   //右下
           px(x+1, y-1) == 255 ||   //右上
           px(x-1, y-1) == 255 ||   //左上
           px(x-1, y+1) == 255;     //左下
}


void NcData::RemoveIsolatedCuttingPoint()
{
    int one_tool_path_length = 1;

    for(int i=1; i<int(cutting_point_all_.size()); i++){   //i=0はG0する点だから，確認する必要はない
        if(cutting_point_all_[i].get_cutting_code_() == 1){
            one_tool_path_length ++;    //G1が連続する数をカウントする
        } else {    //G0のとき
            if(one_tool_path_length <= num_of_ignore_){  //ここでG0する前回の切削経路で，連続するG1が少なければ
                cutting_point_all_.erase(cutting_point_all_.begin() + (i - one_tool_path_length),
                                         cutting_point_all_.begin() + i);
                i -= one_tool_path_length;
            }
            one_tool_path_length = 1;
        }
    }

    //最後のG0が余計な経路ならば除去する．
    //(元のQt版は removeAt(size()-j-1) をループ内で呼んでいたため1点おきに削除されていた．
    // ここでは意図通り末尾の経路をまとめて削除する)
    if(one_tool_path_length <= num_of_ignore_){
        int n = std::min<int>(one_tool_path_length, int(cutting_point_all_.size()));
        cutting_point_all_.erase(cutting_point_all_.end() - n, cutting_point_all_.end());
    }
}


void NcData::RemoveLinearCuttingPoint()
{
    if(tolerance_ == 0){
        cutting_point_output_ = cutting_point_all_;
        return;
    }
    if(cutting_point_all_.empty()){
        return;
    }

    const int n = int(cutting_point_all_.size());
    auto &all = cutting_point_all_;
    auto &out = cutting_point_output_;

    double a, b, c; //直線の方程式 ax + by + c = 0
    double denominator;
    double tmp_distance;
    double max_distance = 0;
    int   output_point_num;

    out.push_back(all[0]);

    //前回G1を出力した点No.
    int G1_i = 0;
    int G0_i = 0;

    for(int i=2; i<n; i++){
        if(all[i].get_cutting_code_() == 1){ //G1する候補ならば
            //前回の送り方向から，大きく方向が変わる点のみをG1出力する．
            a = all[G1_i].get_y_() - all[i].get_y_();
            b = all[i].get_x_() - all[G1_i].get_x_();
            c = double(all[G1_i].get_x_()) * all[i].get_y_() -
                double(all[i].get_x_()) * all[G1_i].get_y_();
            denominator = std::sqrt(a*a+b*b);
            max_distance = 0;
            output_point_num = 0;
            for(int j=G1_i+1; j<i; j++){
                tmp_distance = std::abs(a*all[j].get_x_() + b*all[j].get_y_() + c) / denominator;
                if(max_distance < tmp_distance){
                    max_distance = tmp_distance;
                    output_point_num = j;
                }
            }
            if( max_distance > tolerance_ ){
                out.push_back(all[output_point_num]);
                G1_i = output_point_num;
                i = G1_i + 2;
            }
        } else if(all[i].get_cutting_code_() == 0) {
            //前回リトラクトした点とi-1点の距離がちかければ，一周して戻ってきたということ．前回リトラクトした点をG1として出力する．
            if(CalcDistanceLite(all[i-1], all[G0_i]) <= retract_threshold_){
                out.push_back(all[G0_i]);
                out.back().set_cutting_code_(1);
            } else if(G1_i != i-1){  //前回値を出力していなかった場合は，出力しておく．この点は，非ループ形状の終点だ．
                out.push_back(all[i-1]);
                out.back().set_cutting_code_(1);
            }
            out.push_back(all[i]);
            G0_i = i;
            G1_i = i;
        }
    }
    //切削点データの最後の点がループ形状なら，次の点を出力しておく．
    if(CalcDistanceLite(all[n-1], all[G0_i]) < retract_threshold_){
        out.push_back(all[G0_i]);
        out.back().set_cutting_code_(1);
    } else if(G1_i != n-1){  //最後の点を出力していなかった場合は，出力しておく
        out.push_back(all[n-1]);
        out.back().set_cutting_code_(1);
    }
}


void NcData::RouteOptimization2Opt()
{
    const int n = int(cutting_point_all_.size());
    if(n<=2){
        return;
    }
    auto &all = cutting_point_all_;

    int max_distance;
    int tmp_distance;
    int max_j;
    int distance_ij;
    int distance_i1j1;

    std::vector<int> distance(n-1);

    //リトラクトするコストを与えることで，総切削距離が短い経路を選ぶようになる
    int retract_cost = retract_height_ * 2;

    bool opt = true;
    for(int k=0; k<100; k++){
        opt = false;

        //高速化のため，あらかじめ点間の距離を配列に格納しておく．
        for(int i=0; i<n-1; i++){
            distance[i] = CalcDistanceLite(all[i], all[i+1]);
            if(distance[i] > retract_threshold_ ){
                distance[i] += retract_cost;
            }
        }

        for(int i=0; i<n-3; i++){
            //すでに十分近い点は，最適化の計算から除外する
            if(distance[i] == 1) continue;
            max_distance = 0;
            max_j = 0;
            for(int j=i+2; j<n-2; j++){
                if(distance[j] == 1) continue;
                distance_ij = CalcDistanceLite(all[i], all[j]);
                if(distance_ij > retract_threshold_ ){
                    distance_ij += retract_cost;
                }
                distance_i1j1 = CalcDistanceLite(all[i+1], all[j+1]);
                if(distance_i1j1 > retract_threshold_ ){
                    distance_i1j1 += retract_cost;
                }
                tmp_distance = distance[i] + distance[j] - distance_ij - distance_i1j1;
                if(tmp_distance - max_distance > 0){
                    max_distance = tmp_distance;
                    max_j = j;
                }
            }
            if( max_j != 0 && max_distance > 0 ){    //もし，j番目の方が距離が短ければ
                //入れ替える
                for(int m=0; m<int((max_j-i)/2.); m++){
                    std::swap(all[i+1+m], all[max_j-m]);
                }
                //入れ替えた部分だけ距離を計算しなおす
                for(int m=i; m<=max_j; m++){
                    distance[m] = CalcDistanceLite(all[m], all[m+1]);
                    if(distance[m] > retract_threshold_ ){
                        distance[m] += retract_cost;
                    }
                }
                opt = true;
            }
        }
        if(!opt) break;
    }
}


void NcData::MakeCuttingCode()
{
    if(cutting_point_all_.empty()) return;

    //データ最初の点は，G0する点だ
    cutting_point_all_[0].set_cutting_code_(0);

    for(int i=0; i<int(cutting_point_all_.size())-1; i++){
        //次の点がG0する点なのか，G1する点なのか設定する
        if(CalcDistanceLite(cutting_point_all_[i], cutting_point_all_[i+1]) <= retract_threshold_){
            cutting_point_all_[i+1].set_cutting_code_(1);
        } else {
            cutting_point_all_[i+1].set_cutting_code_(0);
        }
    }
}


void NcData::GenerateNcString()
{
    if(cutting_point_output_.empty()) return;
    auto &out = cutting_point_output_;
    double x, y;

    //先頭と末尾の "%%" は元のQt版と同じ (QString::appendなので%はエスケープされずそのまま出力される)
    Append("%%\n(GENERATED BY PIC2NC);\n"
           "G17G90G40G80;\n"
           "N100(CONTOUR CUT);\n");
    AppendF("G90G54S%dF%d;\n", spindle_speed_, feed_rate_);
    AppendF("G0Z%.3lf;\n", retract_height_ + offset_z_);
    Append("M3;\n");

    x =   out[0].get_x_()*scale_ + offset_x_;
    y = - out[0].get_y_()*scale_ + offset_y_;
    AppendF("X%.3lfY%.3lf;\n", x, y);
    AppendF("G1Z%.3lf;\n", cutting_depth_ + offset_z_);

    for(int i=1; i<int(out.size()); i++){
        x =   out[i].get_x_()*scale_ + offset_x_;
        y = - out[i].get_y_()*scale_ + offset_y_;

        if(out[i].get_cutting_code_() == 1){ //G1する候補ならば
            AppendF("X%.3lfY%.3lf;\n", x, y);
        } else {
            AppendF("Z%.3lf;\n", retract_height_ + offset_z_);
            AppendF("G0X%.3lfY%.3lf;\n", x, y);
            AppendF("G1Z%.3lf;\n", cutting_depth_ + offset_z_);
        }
    }

    //最後のリトラクト
    AppendF("G1Z%.3lf;\n", retract_height_ + offset_z_);
    Append("M5;\n");
    Append("G0X0.Y0.;\n");
    Append("M30;\n");
    Append("%%\n");
}


void NcData::GenerateDxfString()
{
    auto &out = cutting_point_output_;
    double x1, y1, x2, y2;
    Append("0\n"
           "SECTION\n"
           "2\n"
           "HEADER\n"
           "9\n"
           "$INSUNITS\n"
           "70\n"
           "4\n"
           "0\n"
           "ENDSEC\n"
           "0\n"
           "SECTION\n"
           "2\n"
           "ENTITIES\n");
    for(int i=1; i<int(out.size()); i++){
        if(out[i].get_cutting_code_() == 1){
            x1 =   out[i-1].get_x_()*scale_ + offset_x_;
            y1 = - out[i-1].get_y_()*scale_ + offset_y_ + work_height_;
            x2 =   out[i  ].get_x_()*scale_ + offset_x_;
            y2 = - out[i  ].get_y_()*scale_ + offset_y_ + work_height_;
            Append("0\nLINE\n8\n0\n");
            AppendF("10\n%.3lf\n20\n%.3lf\n", x1, y1);
            AppendF("11\n%.3lf\n21\n%.3lf\n", x2, y2);
        }
    }

    Append("0\nENDSEC\n0\nEOF\n");
}


int NcData::GetTriangleRotationDirection(cv::Point2d vertex0, cv::Point2d vertex1, cv::Point2d vertex2)
{
    double cross_product = (vertex1.x - vertex0.x)*(vertex2.y - vertex0.y) - (vertex1.y - vertex0.y)*(vertex2.x - vertex0.x);
    if(cross_product > 0){
        return 1;
    } else if(cross_product < 0){
        return -1;
    } else {
        return 0;
    }
}


cv::Point2d NcData::GetIntersection(cv::Point2d A, cv::Point2d B, cv::Point2d C, cv::Point2d D)
{
    double a1 = B.y - A.y;
    double b1 = A.x - B.x;
    double c1 = a1*A.x + b1*A.y;

    double a2 = D.y - C.y;
    double b2 = C.x - D.x;
    double c2 = a2*C.x + b2*C.y;

    double det = a1*b2 - a2*b1;
    if(det<0.000001 && det>-0.000001){
        return cv::Point2d(-1,-1);  //交点がない場合
    } else {
        double x = (b2*c1 - b1*c2) / det;
        double y = (a1*c2 - a2*c1) / det;
        return cv::Point2d(x, y);
    }
}


double NcData::GetG0Length()
{
    double g0_length = 0;
    //i=0は最初の点なので計算から除外する
    for (int i=1; i<int(cutting_point_output_.size()); i++){
        if(cutting_point_output_[i].get_cutting_code_() == 0){
            g0_length += CalcDistance(cutting_point_output_[i-1], cutting_point_output_[i]) + retract_height_;
        }
    }
    g0_length *= scale_;
    return g0_length;
}


double NcData::GetG1Length()
{
    double g1_length = 0;
    for (int i=1; i<int(cutting_point_output_.size()); i++){
        if(cutting_point_output_[i].get_cutting_code_() == 0){
            g1_length += retract_height_;
        } else {
            g1_length += CalcDistance(cutting_point_output_[i-1], cutting_point_output_[i]);
        }
    }
    g1_length *= scale_;
    return g1_length;
}


//厳密な距離
double NcData::CalcDistance(CuttingPoint p1, CuttingPoint p2)
{
    double dx = p1.get_x_() - p2.get_x_();
    double dy = p1.get_y_() - p2.get_y_();
    return std::sqrt(dx*dx + dy*dy);
}


//平方根無しのざっくり距離 (チェビシェフ距離)
int NcData::CalcDistanceLite(CuttingPoint p1, CuttingPoint p2)
{
    return std::max( std::abs( p1.get_x_() - p2.get_x_() ), std::abs( p1.get_y_() - p2.get_y_() ) );
}


void NcData::set_progress_bar_value_(int value)
{
    if (progress_bar_value_ == value) return;
    progress_bar_value_ = value;
    if(on_progress_) on_progress_(progress_bar_value_);
}


void NcData::GenerateStlString()
{
    auto &out = cutting_point_output_;
    const int n_out = int(out.size());

    // Phase.1: STLファイルのヘッダを出力する
    Append("solid\n");

    // Phase.2: OpenCVによるドロネー分割を行う．
    std::vector<cv::Vec6d> triangle_list_q;
    {
        cv::Rect rect(0, 0, image_.cols, image_.rows);
        cv::Subdiv2D subdiv(rect);
        for(int i=0; i<n_out; i++){
            subdiv.insert(cv::Point2f(out[i].get_x_(), out[i].get_y_()));
        }
        std::vector<cv::Vec6f> triangle_list;
        subdiv.getTriangleList(triangle_list);
        triangle_list_q.reserve(triangle_list.size());
        for(auto& triangle : triangle_list){
            triangle_list_q.push_back(triangle);
        }
    }

    // Phase.3: ドロネー分割の三角形の修正
    //         画像のエッジに交差する三角形を，交点で分割して交差しないようにする．
    cv::Point2d p0, p1;
    cv::Point2d vertex0, vertex1, vertex2;
    cv::Point2d intersection;

    for(int i=0; i<n_out-1; i++){
        //早送り経路の場合は，交差判定を行わない
        if(out[i+1].get_cutting_code_() == 0) continue;

        p0 = cv::Point2d(out[i].get_x_(), out[i].get_y_());
        p1 = cv::Point2d(out[i+1].get_x_(), out[i+1].get_y_());

        bool intersection_was_found = true;
        for(int j=0; j<50 && intersection_was_found; j++){
            intersection_was_found = false;
            //元のQt版と同様，ループ中に追加された三角形はこの周回では調べない．
            //push_backで参照が無効になるので，インデックスでアクセスする．
            const size_t num_triangles = triangle_list_q.size();
            for(size_t t=0; t<num_triangles; t++){
                const cv::Vec6d triangle = triangle_list_q[t];
                vertex0 = cv::Point2d(triangle[0], triangle[1]);
                vertex1 = cv::Point2d(triangle[2], triangle[3]);
                vertex2 = cv::Point2d(triangle[4], triangle[5]);

                //三角形の辺①
                if(intersect(p0, p1, vertex0, vertex1)){
                    intersection = GetIntersection(p0, p1, vertex0, vertex1);
                    if(intersection.x != -1 && intersection.y != -1){
                        intersection_was_found = true;
                        triangle_list_q.push_back(cv::Vec6d(intersection.x, intersection.y, triangle[0], triangle[1], triangle[4], triangle[5]));
                        triangle_list_q[t][0] = intersection.x;
                        triangle_list_q[t][1] = intersection.y;
                        continue;
                    }
                }
                //三角形の辺②
                if(intersect(p0, p1, vertex1, vertex2)){
                    intersection = GetIntersection(p0, p1, vertex1, vertex2);
                    if(intersection.x != -1 && intersection.y != -1){
                        intersection_was_found = true;
                        triangle_list_q.push_back(cv::Vec6d(intersection.x, intersection.y, triangle[0], triangle[1], triangle[2], triangle[3]));
                        triangle_list_q[t][2] = intersection.x;
                        triangle_list_q[t][3] = intersection.y;
                        continue;
                    }
                }
                //三角形の辺③
                if(intersect(p0, p1, vertex2, vertex0)){
                    intersection = GetIntersection(p0, p1, vertex2, vertex0);
                    if(intersection.x != -1 && intersection.y != -1){
                        intersection_was_found = true;
                        triangle_list_q.push_back(cv::Vec6d(intersection.x, intersection.y, triangle[2], triangle[3], triangle[4], triangle[5]));
                        triangle_list_q[t][4] = intersection.x;
                        triangle_list_q[t][5] = intersection.y;
                    }
                }
            }
        }
        //Phase.3は重いので，80〜99%の範囲で進捗を通知する
        if(n_out > 1) set_progress_bar_value_(80 + (19 * i) / n_out);
    }

    std::vector<cv::Vec6d> triangle_list_output;

    //重心位置の画素が黒色の三角形のみを出力する
    for(auto& triangle : triangle_list_q){
        int mass_x = std::round((triangle[0] + triangle[2] + triangle[4]) / 3.);
        int mass_y = std::round((triangle[1] + triangle[3] + triangle[5]) / 3.);
        if(mass_x < 0 || mass_x >= image_.cols || mass_y < 0 || mass_y >= image_.rows) continue;
        if( px(mass_x, mass_y) != 255 ){
            triangle_list_output.push_back(triangle);
        }
    }

    //三角形の頂点の回転方向を確認し，時計回りの場合は頂点の位置を入れ替える
    for(auto& triangle : triangle_list_output){
        cv::Point2d v0(triangle[0], triangle[1]);
        cv::Point2d v1(triangle[2], triangle[3]);
        cv::Point2d v2(triangle[4], triangle[5]);
        if(GetTriangleRotationDirection(v0, v1, v2) == -1){
            triangle[2] = v2.x;
            triangle[3] = v2.y;
            triangle[4] = v1.x;
            triangle[5] = v1.y;
        }
    }

    // Phase.4: 三角形の出力
    double x1, y1, x2, y2, x3, y3;
    for (auto &triangle : triangle_list_output) {
        x1 =  triangle[0] * scale_ + offset_x_;
        y1 = -triangle[1] * scale_ + offset_y_ + work_height_;
        x2 =  triangle[2] * scale_ + offset_x_;
        y2 = -triangle[3] * scale_ + offset_y_ + work_height_;
        x3 =  triangle[4] * scale_ + offset_x_;
        y3 = -triangle[5] * scale_ + offset_y_ + work_height_;

        //底面
        Append("facet normal 0.0 0.0 -1.0\nouter loop\n");
        AppendF("vertex %.6lf %.6lf 0.0\n", x1, y1);
        AppendF("vertex %.6lf %.6lf 0.0\n", x2, y2);
        AppendF("vertex %.6lf %.6lf 0.0\n", x3, y3);
        Append("endloop\nendfacet\n");

        //天面
        Append("facet normal 0.0 0.0 1.0\nouter loop\n");
        AppendF("vertex %.6lf %.6lf %.6lf\n", x2, y2, stl_height_);
        AppendF("vertex %.6lf %.6lf %.6lf\n", x1, y1, stl_height_);
        AppendF("vertex %.6lf %.6lf %.6lf\n", x3, y3, stl_height_);
        Append("endloop\nendfacet\n");
    }

    //側面
    int g0_itr = 0; //ループの先頭のインデックス
    int direction = 0;  //正の値：右回り，負の値：左回り
    for(int i=0; i<n_out-1; i++){
        if(out[i+1].get_cutting_code_() == 1 && i!=n_out-2){
            //多角形の外向き法線方向の画素を見て，ループの回転方向を推定する
            double mean_x = (out[i].get_x_() + out[i+1].get_x_()) / 2;
            double mean_y = (out[i].get_y_() + out[i+1].get_y_()) / 2;
            double diff_x = out[i+1].get_x_() - out[i].get_x_();
            double diff_y = out[i+1].get_y_() - out[i].get_y_();
            double diff_length = std::sqrt(diff_x*diff_x + diff_y*diff_y);
            int normal_x = std::round(mean_x + diff_y / diff_length * 2);    //2ピクセル先の画素を見に行っている．
            int normal_y = std::round(mean_y - diff_x / diff_length * 2);

            if(normal_x < 0 || normal_x >= image_.cols || normal_y < 0 || normal_y >= image_.rows){
                //何もしない
            } else if( px(normal_x, normal_y) != 255 ){
                direction--;
            } else {
                direction++;
            }
        } else {    //１経路分を一気に出力する
            for(int j=g0_itr; j<i || j==n_out-2; j++){
                x1 = out[j].get_x_() * scale_ + offset_x_;
                y1 = - out[j].get_y_() * scale_ + offset_y_ + work_height_;
                x2 = out[j+1].get_x_() * scale_ + offset_x_;
                y2 = - out[j+1].get_y_() * scale_ + offset_y_ + work_height_;
                x3 = x1;
                y3 = y1;

                //三角形の法線ベクトルを三角形の辺ベクトルの外積として求める
                double vector1_x = x2 - x1;
                double vector1_y = y2 - y1;
                double vector1_z = 0.0;
                double vector2_x = x3 - x1;
                double vector2_y = y3 - y1;
                double vector2_z = stl_height_;
                double normal_vector_x = vector1_y * vector2_z - vector1_z * vector2_y;
                double normal_vector_y = vector1_z * vector2_x - vector1_x * vector2_z;
                double normal_vector_length = std::sqrt(normal_vector_x*normal_vector_x + normal_vector_y*normal_vector_y);
                normal_vector_x /= normal_vector_length;
                normal_vector_y /= normal_vector_length;

                if(direction < 0){ //三角形の向きを正回転に記述する
                    AppendF("facet normal %.6lf %.6lf 0.0\nouter loop\n", normal_vector_x, normal_vector_y);
                    AppendF("vertex %.6lf %.6lf 0.0\n", x1, y1);
                    AppendF("vertex %.6lf %.6lf 0.0\n", x2, y2);
                    AppendF("vertex %.6lf %.6lf %.6lf\n", x3, y3, stl_height_);
                    Append("endloop\nendfacet\n");

                    x3 = x2;
                    y3 = y2;
                    AppendF("facet normal %.6lf %.6lf 0.0\nouter loop\n", normal_vector_x, normal_vector_y);
                    AppendF("vertex %.6lf %.6lf %.6lf\n", x2, y2, stl_height_);
                    AppendF("vertex %.6lf %.6lf %.6lf\n", x1, y1, stl_height_);
                    AppendF("vertex %.6lf %.6lf 0.0\n", x3, y3);
                    Append("endloop\nendfacet\n");
                } else { //三角形の向きを逆回転に記述する
                    normal_vector_x *= -1;
                    normal_vector_y *= -1;

                    AppendF("facet normal %.6lf %.6lf 0.0\nouter loop\n", normal_vector_x, normal_vector_y);
                    AppendF("vertex %.6lf %.6lf 0.0\n", x2, y2);
                    AppendF("vertex %.6lf %.6lf 0.0\n", x1, y1);
                    AppendF("vertex %.6lf %.6lf %.6lf\n", x3, y3, stl_height_);
                    Append("endloop\nendfacet\n");

                    x3 = x2;
                    y3 = y2;
                    AppendF("facet normal %.6lf %.6lf 0.0\nouter loop\n", normal_vector_x, normal_vector_y);
                    AppendF("vertex %.6lf %.6lf %.6lf\n", x1, y1, stl_height_);
                    AppendF("vertex %.6lf %.6lf %.6lf\n", x2, y2, stl_height_);
                    AppendF("vertex %.6lf %.6lf 0.0\n", x3, y3);
                    Append("endloop\nendfacet\n");
                }
            }
            g0_itr = i+1;
            direction = 0;
        }
    }

    Append("endsolid\n");
}


// 線分ABと線分CDが交差していればtrue
bool NcData::intersect(cv::Point2d A, cv::Point2d B, cv::Point2d C, cv::Point2d D)
{
    //線分の端の点が一致している場合は，交差していないと判定する
    if(A==C || A==D || B==C || B==D) return false;

    //数学的にはゼロ以下であれば良いのだが，誤差を考慮して-0.5とする
    if(((A.y-C.y)*(B.x-A.x) - (A.x-C.x)*(B.y-A.y)) * ((A.y-D.y)*(B.x-A.x) - (A.x-D.x)*(B.y-A.y)) < -0.5){
        if(((C.y-A.y)*(D.x-C.x) - (C.x-A.x)*(D.y-C.y)) * ((C.y-B.y)*(D.x-C.x) - (C.x-B.x)*(D.y-C.y)) < -0.5){
            return true;
        }
    }

    return false;
}
